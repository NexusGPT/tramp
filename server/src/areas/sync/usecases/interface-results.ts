import { createHash } from "node:crypto";
import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { codingIdsOfMovement, markCodingsReady, markCodingsSynced } from "../adapters/coding-store.js";
import type { Db } from "../adapters/db.js";
import { itemIn, updateItem } from "../adapters/item-store.js";
import type { SyncItemRow } from "../adapters/item-store.js";
import { SENT_STATES } from "../domain/rules.js";
import { notifySynced } from "../run/notify.js";
import { parse } from "./parse.js";

/** docs/spec/accounting-sync.md section 7 SYNC_REPORT_MAX: "A sync report takes at most 5,000 successes and 5,000 failures." */
export const SYNC_REPORT_MAX = 5000;

export const SyncResultsBody = z
  .object({
    idempotencyKey: z.string().trim().min(1).max(200),
    syncRequestId: z.string().max(100).optional(),
    successes: z.array(z.object({ id: z.string(), remoteId: z.string().min(1).max(200), remoteLink: z.string().url().max(500).nullable().optional() }).strict()).max(SYNC_REPORT_MAX),
    failures: z.array(z.object({ id: z.string(), message: z.string().min(1).max(1000) }).strict()).max(SYNC_REPORT_MAX),
  })
  .strict();

/** The run that records one report: its id is derived from the organisation and the key, so a replay finds it. */
const reportRunId = (organisationId: string, key: string) => `syr_r${createHash("sha256").update(`${organisationId}\n${key}`).digest("hex").slice(0, 24)}`;

/**
 * reportSyncResults (SYNC-30, a developer token of the organisation). Every id must be a sync item of the token's own
 * organisation and entities: one id outside answers 404 not_found and NOTHING is written (SYNC-HR-10). A success on an
 * item the software already holds under another id answers conflict. The idempotency key is the report's run: the same
 * key again answers the first report's counts and writes nothing (a replayed call has one effect).
 */
export async function reportSyncResults(ctx: UseCaseContext, rawBody: unknown): Promise<{ id: string; synced: number; failed: number; replayed: boolean }> {
  const session = sessionOf(ctx);
  const body = parse(SyncResultsBody, rawBody);
  const runId = reportRunId(session.organisationId, body.idempotencyKey);
  const now = ctx.ports.clock.now();
  const db = dbOf(ctx);
  const result = await withTransaction(db, async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [runId]);
    const done = await tx.query(`SELECT synced_count, failed_count FROM sync_run WHERE id = $1 AND organisation_id = $2`, [runId, session.organisationId]);
    if (done.rows[0]) {
      // The same key again: the same report answers the first one's counts; another report under it is a conflict.
      if (!(await sameReport(tx, runId, body))) throw new ApiFailure("conflict", "this idempotency key was used for another report");
      return { id: runId, synced: Number(done.rows[0].synced_count), failed: Number(done.rows[0].failed_count), replayed: true, items: null };
    }
    const items = new Map<string, SyncItemRow>();
    for (const { id } of [...body.successes, ...body.failures]) {
      const item = await itemIn(tx, session.entityIds, id, true);
      if (item === null || item.organisationId !== session.organisationId) throw new ApiFailure("not_found", "no such record");
      items.set(id, item);
    }
    for (const s of body.successes) {
      const item = items.get(s.id)!;
      if ((SENT_STATES as readonly string[]).includes(item.state) && item.remoteId !== null && item.remoteId !== s.remoteId) {
        throw new ApiFailure("conflict", `the item ${s.id} is already synced as ${item.remoteId}`);
      }
    }
    // A failure never turns an entry the software holds back into "failed": that is reportUnsyncs' job, after a check.
    const sent = body.failures.find((f) => (SENT_STATES as readonly string[]).includes(items.get(f.id)!.state));
    if (sent) throw new ApiFailure("conflict", `the item ${sent.id} is already synced: report it unsynced instead`);
    const first = items.values().next().value;
    if (first === undefined) throw new ApiFailure("invalid", "the report names no item");
    await tx.query(
      `INSERT INTO sync_run (id, organisation_id, connection_id, entity_ids, trigger, started_by, started_at, finished_at, synced_count, failed_count, skipped_count)
       VALUES ($1, $2, $3, $4::text[], 'interface', $5, $6, $6, $7, $8, 0)`,
      [runId, session.organisationId, first.connectionId, [...new Set([...items.values()].map((i) => i.entityId))], session.personId, now, body.successes.length, body.failures.length],
    );
    for (const s of body.successes) {
      const item = items.get(s.id)!;
      await updateItem(tx, item.id, { state: "synced", remote_id: s.remoteId, remote_link: s.remoteLink ?? null, synced_at: now, error_message: null, run_id: runId });
      await markCodingsSynced(tx, await codingIdsOfMovement(tx, item.entityId, item.subjectId), "port", s.remoteId, now);
    }
    for (const f of body.failures) await updateItem(tx, f.id, { state: "failed", error_message: f.message, run_id: runId });
    return { id: runId, synced: body.successes.length, failed: body.failures.length, replayed: false, items: [...items.values()] };
  });
  // After the commit, once per newly synced item (a replay notifies nothing again).
  for (const s of result.replayed ? [] : body.successes) {
    const item = result.items!.find((i) => i.id === s.id)!;
    await notifySynced(db, { organisationId: session.organisationId, entityId: item.entityId, personId: session.personId, syncItemId: item.id, subjectType: item.subjectType, subjectId: item.subjectId, connectionId: item.connectionId, at: now });
  }
  return { id: result.id, synced: result.synced, failed: result.failed, replayed: result.replayed };
}

/** True when the report under this run is exactly the one recorded: same items, same software ids, same messages. */
async function sameReport(tx: Db, runId: string, body: z.infer<typeof SyncResultsBody>): Promise<boolean> {
  const r = await tx.query(`SELECT id, state, coalesce(remote_id, '') AS remote_id, coalesce(error_message, '') AS message FROM sync_item WHERE run_id = $1`, [runId]);
  const held = new Map(r.rows.map((x) => [String(x.id), x as { state: string; remote_id: string; message: string }]));
  if (held.size !== body.successes.length + body.failures.length) return false;
  return body.successes.every((x) => held.get(x.id)?.state === "synced" && held.get(x.id)?.remote_id === x.remoteId) && body.failures.every((x) => held.get(x.id)?.state === "failed" && held.get(x.id)?.message === x.message);
}

export const UnsyncReportBody = z.object({ ids: z.array(z.string()).min(1).max(SYNC_REPORT_MAX) }).strict();

/** reportUnsyncs (SYNC-31): the software no longer holds these; each goes back to ready. One unknown id: 404, nothing written. */
export async function reportUnsyncs(ctx: UseCaseContext, rawBody: unknown): Promise<{ id: string; unsynced: number }> {
  const session = sessionOf(ctx);
  const body = parse(UnsyncReportBody, rawBody);
  return withTransaction(dbOf(ctx), async (tx) => {
    const items: SyncItemRow[] = [];
    for (const id of body.ids) {
      const item = await itemIn(tx, session.entityIds, id, true);
      if (item === null || item.organisationId !== session.organisationId) throw new ApiFailure("not_found", "no such record");
      items.push(item);
    }
    let unsynced = 0;
    for (const item of items) {
      if (!(SENT_STATES as readonly string[]).includes(item.state)) continue;
      await updateItem(tx, item.id, { state: "marked_unsynced", by: session.personId });
      await markCodingsReady(tx, item.entityId, [item.subjectId]);
      unsynced += 1;
    }
    return { id: body.ids[0]!, unsynced };
  });
}
