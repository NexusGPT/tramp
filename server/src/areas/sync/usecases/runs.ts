import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { Session, UseCaseContext } from "../../../ports/index.js";
import { activeConnectionOf, connectionById } from "../adapters/connection-store.js";
import type { AccountingConnection } from "../adapters/connection-store.js";
import type { Db } from "../adapters/db.js";
import { itemIn, listItems } from "../adapters/item-store.js";
import type { SyncItemRow } from "../adapters/item-store.js";
import { runIn, startRunOnce } from "../adapters/run-store.js";
import type { SyncRunRow } from "../adapters/run-store.js";
import { DIRECT_PROVIDERS } from "../domain/providers.js";
import { SENT_STATES } from "../domain/rules.js";
import { accountingPortOf } from "../port-of.js";
import { executeRun } from "../run/execute-run.js";
import { foundOr404 } from "./items.js";
import { parse } from "./parse.js";

export const StartSyncRunBody = z
  .object({ entityIds: z.array(z.string()).min(1).max(50).optional(), itemIds: z.array(z.string()).min(1).max(500).optional() })
  .strict()
  .refine((b) => (b.entityIds === undefined) !== (b.itemIds === undefined), "send entityIds (Sync all) or itemIds (Sync selected), one of the two");

/** The direct connection an entity books into, or 400 invalid naming why there is none (startSyncRun's `invalid`). */
async function directConnectionOf(db: Db, entityId: string): Promise<AccountingConnection> {
  const conn = await activeConnectionOf(db, entityId);
  if (!conn) throw new ApiFailure("invalid", `the entity ${entityId} has no accounting software linked`);
  if (!DIRECT_PROVIDERS.has(conn.provider)) throw new ApiFailure("invalid", `the entity ${entityId} books through a ${conn.provider} connection: use Export`);
  return conn;
}

async function newRun(db: CoreDatabase, session: Session, conn: AccountingConnection, entityIds: string[], now: string, trigger: "button" | "retry" = "button"): Promise<SyncRunRow> {
  const { run, started } = await startRunOnce(db, { organisationId: session.organisationId, connectionId: conn.id, entityIds, trigger, startedBy: session.personId, startedAt: now });
  if (!started) throw new ApiFailure("conflict", `a sync is already running, started ${run.startedAt ?? ""}`.trim());
  return run;
}

/**
 * Sync all (entityIds): one run per connection, queued for the run job; the screen follows it with getSyncRun.
 * One request covers several entities, each sent to its own company (SYNC-13). Sync selected (itemIds): the picked
 * rows are sent now and the answer is the finished run.
 */
export async function startSyncRun(ctx: UseCaseContext, rawBody: unknown): Promise<SyncRunRow & { runs: SyncRunRow[] }> {
  const session = sessionOf(ctx);
  const body = parse(StartSyncRunBody, rawBody);
  const db = dbOf(ctx);
  const now = ctx.ports.clock.now();
  if (body.entityIds) {
    const byConnection = new Map<string, { conn: AccountingConnection; entityIds: string[] }>();
    for (const entityId of [...new Set(body.entityIds)]) {
      const conn = await directConnectionOf(db.pool, entityId);
      byConnection.set(conn.id, { conn, entityIds: [...(byConnection.get(conn.id)?.entityIds ?? []), entityId] });
    }
    const runs: SyncRunRow[] = [];
    for (const { conn, entityIds } of byConnection.values()) runs.push(await newRun(db, session, conn, entityIds, now));
    return { ...runs[0]!, runs };
  }
  const items: SyncItemRow[] = [];
  for (const id of body.itemIds!) items.push(foundOr404(await itemIn(db.pool, session.entityIds, id)));
  const fresh = items.filter((i) => !(SENT_STATES as readonly string[]).includes(i.state));
  if (fresh.length === 0) throw new ApiFailure("conflict", "every picked item is already synced");
  const entityIds = [...new Set(fresh.map((i) => i.entityId))];
  const conn = await directConnectionOf(db.pool, entityIds[0]!);
  const run = await newRun(db, session, conn, entityIds, now);
  await executeRun({ db, port: accountingPortOf(ctx.ports), files: ctx.ports.files, now }, run, conn, fresh.map((i) => i.subjectId));
  const done = foundOr404(await runIn(db.pool, session.organisationId, session.entityIds, run.id));
  return { ...done, runs: [done] };
}

/** Retry one failed row (SYNC-07): a run of that one subject, sent now; the answer is the item after it. */
export async function retrySyncItem(ctx: UseCaseContext, itemId: string): Promise<SyncItemRow> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const item = foundOr404(await itemIn(db.pool, session.entityIds, itemId));
  if ((SENT_STATES as readonly string[]).includes(item.state)) throw new ApiFailure("conflict", "this item is already synced");
  const conn = await connectionById(db.pool, item.connectionId);
  if (!conn || conn.organisationId !== session.organisationId || conn.state !== "linked" || !conn.isActive) throw new ApiFailure("invalid", "this item's accounting software is no longer linked");
  const run = await newRun(db, session, conn, [item.entityId], ctx.ports.clock.now(), "retry");
  await executeRun({ db, port: accountingPortOf(ctx.ports), files: ctx.ports.files, now: ctx.ports.clock.now() }, run, conn, [item.subjectId]);
  return foundOr404(await itemIn(db.pool, session.entityIds, itemId));
}

/** A run with its progress and summary: counts per state, the skipped rows with their reason, the failed with the software's message. */
export async function getSyncRun(ctx: UseCaseContext, runId: string): Promise<SyncRunRow & { items: SyncItemRow[]; done: boolean }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const run = foundOr404(await runIn(db, session.organisationId, session.entityIds, runId));
  const items = await listItems(db, { entityIds: run.entityIds, runId: run.id });
  return { ...run, items, done: run.finishedAt !== null };
}
