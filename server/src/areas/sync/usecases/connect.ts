import { z } from "zod";
import { dbOf, requireEntityInScope, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext, V2ConnectionStart } from "../../../ports/index.js";
import { connectionIn } from "../adapters/connection-store.js";
import type { AccountingConnection } from "../adapters/connection-store.js";
import { newIdOf } from "../adapters/db.js";
import { sealCredential } from "../secrets.js";
import { parse } from "./parse.js";

const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/;

export const ConnectBody = z
  .object({
    kind: z.literal("accounting"),
    entityId: z.string(),
    provider: z.enum(["odoo", "exact_online", "xero", "quickbooks_online", "file", "sftp"]),
    baseUrl: z.string().url().max(300).optional(),
    database: z.string().trim().min(1).max(100).optional(),
    user: z.string().trim().min(1).max(200).optional(),
    key: z.string().min(8).max(500).optional(),
    remoteCompanyId: z.string().trim().min(1).max(100).optional(),
    label: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

const LABEL: Record<string, string> = { odoo: "Odoo", exact_online: "Exact Online", xero: "Xero", quickbooks_online: "QuickBooks Online", file: "File export", sftp: "SFTP" };

/**
 * Connect (4.1, the connection request of security-roles.md with kind accounting, handed here by the core's
 * registerConnectionKind). Odoo: address (https, or a local address), database, user, key; the key is sealed into
 * secret_ciphertext and never answered, logged or put in an event (SYNC-HR-07). Exact Online, Xero and QuickBooks
 * open their own sign-in page: tramp's app registration with each is a step for the person who runs the copy, so they answer not_built.
 * "An entity books into one software at a time": another linked software of the entity answers conflict.
 */
export async function connectAccounting(ctx: UseCaseContext, raw: V2ConnectionStart): Promise<{ connection: AccountingConnection & Record<string, unknown>; authorise: null }> {
  const session = sessionOf(ctx);
  const b = parse(ConnectBody, raw);
  requireEntityInScope(session, b.entityId);
  if (b.provider === "exact_online" || b.provider === "xero" || b.provider === "quickbooks_online") {
    throw new ApiFailure("not_built", `${LABEL[b.provider]} signs in on its own page: tramp's app registration with it is not made yet`);
  }
  if (b.provider === "odoo") {
    const missing = (["baseUrl", "database", "key"] as const).filter((f) => b[f] === undefined);
    if (missing.length > 0) throw new ApiFailure("invalid", `Odoo needs ${missing.join(", ")}`, { fields: missing.map((path) => ({ path, problem: "required" })) });
    if (!b.baseUrl!.startsWith("https://") && !LOCAL.test(b.baseUrl!)) throw new ApiFailure("invalid", "the Odoo address must be https (or a local address)", { fields: [{ path: "baseUrl", problem: "not https" }] });
  }
  const now = ctx.ports.clock.now();
  const sealed = b.key === undefined ? null : sealCredential({ database: b.database ?? null, user: b.user ?? null, key: b.key }, b.key);
  const db = dbOf(ctx);
  const id = await withTransaction(db, async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext('sync_connect:' || $1))`, [b.entityId]);
    const linked = await tx.query(
      `SELECT id, provider, coalesce(base_url, '') AS base_url FROM connection WHERE kind = 'accounting' AND entity_id = $1 AND state = 'linked' AND is_active`,
      [b.entityId],
    );
    const same = linked.rows.find((r) => r.provider === b.provider && r.base_url === (b.baseUrl ?? ""));
    const other = linked.rows.find((r) => r !== same);
    if (other) throw new ApiFailure("conflict", `this entity already books into ${LABEL[String(other.provider)] ?? other.provider}: disconnect it first`);
    const connId = (same?.id as string | undefined) ?? newIdOf("con");
    await tx.query(
      `INSERT INTO connection (id, organisation_id, entity_id, kind, provider, state, label, reach, connected_by, base_url, remote_company_id, is_active,
         secret_ciphertext, secret_last4, secret_set_at)
       VALUES ($1, $2, $3, 'accounting', $4, 'linked', $5, 'entity', $6, $7, $8, true, $9, $10, CASE WHEN $9::text IS NULL THEN NULL ELSE $11::timestamptz END)
       ON CONFLICT (id) DO UPDATE SET state = 'linked', is_active = true, label = EXCLUDED.label, connected_by = EXCLUDED.connected_by,
         remote_company_id = coalesce(EXCLUDED.remote_company_id, connection.remote_company_id), secret_ciphertext = EXCLUDED.secret_ciphertext,
         secret_last4 = EXCLUDED.secret_last4, secret_set_at = EXCLUDED.secret_set_at, disconnected_at = NULL, disconnected_by = NULL`,
      [connId, session.organisationId, b.entityId, b.provider, b.label ?? LABEL[b.provider], session.personId, b.baseUrl ?? null, b.remoteCompanyId ?? null,
        sealed?.ciphertext ?? null, sealed?.last4 ?? null, now],
    );
    return connId;
  });
  const connection = await connectionIn(db.pool, session.organisationId, session.entityIds, id);
  if (!connection) throw new ApiFailure("internal", "the connection just written cannot be read back");
  return { connection: { ...connection }, authorise: null };
}
