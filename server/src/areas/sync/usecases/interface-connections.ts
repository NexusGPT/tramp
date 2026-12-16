import { z } from "zod";
import { dbOf, requireEntityInScope, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { activeConnectionOf, connectionIn } from "../adapters/connection-store.js";
import type { AccountingConnection } from "../adapters/connection-store.js";
import { newIdOf } from "../adapters/db.js";
import { DIRECT_PROVIDERS } from "../domain/providers.js";
import { foundOr404 } from "./items.js";
import { parse } from "./parse.js";
import { readyRowsOf } from "./ready-rows.js";
import type { ReadyRow } from "./ready-rows.js";

export const RegisterBody = z.object({ entityId: z.string(), name: z.string().trim().min(1).max(100), active: z.boolean() }).strict();
/** "Interface connection settings start off" (section 7): entity selection, sync buttons, supplier creation, supplier credits. */
export const InterfaceSettings = z
  .object({ settings: z.object({ entitySelection: z.boolean(), syncButtons: z.boolean(), supplierCreation: z.boolean(), supplierCredits: z.boolean() }).partial().strict() })
  .strict();

/** registerInterfaceConnection (SYNC-28): the entity's link to a program; a direct software still active answers conflict. */
export async function registerInterfaceConnection(ctx: UseCaseContext, rawBody: unknown): Promise<AccountingConnection> {
  const session = sessionOf(ctx);
  const body = parse(RegisterBody, rawBody);
  requireEntityInScope(session, body.entityId);
  const db = dbOf(ctx);
  const id = await withTransaction(db, async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext('sync_connect:' || $1))`, [body.entityId]);
    const active = await activeConnectionOf(tx, body.entityId);
    if (active && DIRECT_PROVIDERS.has(active.provider)) throw new ApiFailure("conflict", `this entity books into ${active.provider}: disconnect it first`);
    if (active && active.provider === "interface") return active.id;
    const connId = newIdOf("con");
    await tx.query(
      `INSERT INTO connection (id, organisation_id, entity_id, kind, provider, state, label, reach, connected_by, is_active, config)
       VALUES ($1, $2, $3, 'accounting', 'interface', 'linked', $4, 'entity', $5, $6, $7::jsonb)`,
      [connId, session.organisationId, body.entityId, body.name, session.personId, body.active, JSON.stringify({ entitySelection: false, syncButtons: false, supplierCreation: false, supplierCredits: false })],
    );
    return connId;
  });
  return foundOr404(await connectionIn(db.pool, session.organisationId, session.entityIds, id));
}

async function interfaceIn(ctx: UseCaseContext, connectionId: string): Promise<AccountingConnection> {
  const session = sessionOf(ctx);
  const conn = foundOr404(await connectionIn(dbOf(ctx).pool, session.organisationId, session.entityIds, connectionId));
  if (conn.provider !== "interface") throw new ApiFailure("not_found", "no such record");
  return conn;
}

export async function updateInterfaceConnection(ctx: UseCaseContext, connectionId: string, rawBody: unknown): Promise<AccountingConnection> {
  const body = parse(InterfaceSettings, rawBody);
  const conn = await interfaceIn(ctx, connectionId);
  await dbOf(ctx).pool.query(`UPDATE connection SET config = coalesce(config, '{}'::jsonb) || $2::jsonb WHERE id = $1`, [conn.id, JSON.stringify(body.settings)]);
  return interfaceIn(ctx, connectionId);
}

/** markReadyToMigrate (SYNC-29): an active link answers conflict (it still books). */
export async function markReadyToMigrate(ctx: UseCaseContext, connectionId: string): Promise<AccountingConnection> {
  const conn = await interfaceIn(ctx, connectionId);
  if (conn.isActive) throw new ApiFailure("conflict", "this connection is active: make it inactive first");
  await dbOf(ctx).pool.query(`UPDATE connection SET ready_to_migrate = true WHERE id = $1`, [conn.id]);
  return interfaceIn(ctx, connectionId);
}

/** listReadyItems (SYNC-30): the ready subjects of the token's entities that book through a program. */
export async function listReadyItems(ctx: UseCaseContext, rawQuery: unknown): Promise<{ items: ReadyRow[] }> {
  const session = sessionOf(ctx);
  const q = parse(z.object({ subjectKind: z.string().optional(), cursor: z.string().optional() }).strict(), rawQuery ?? {});
  const db = dbOf(ctx).pool;
  const items: ReadyRow[] = [];
  for (const entityId of session.entityIds) {
    const conn = await activeConnectionOf(db, entityId);
    if (!conn || conn.provider !== "interface" || conn.organisationId !== session.organisationId) continue;
    items.push(...(await readyRowsOf(db, entityId, { requireFields: true, ...(q.subjectKind ? { kind: q.subjectKind } : {}) })).rows);
  }
  return { items };
}
