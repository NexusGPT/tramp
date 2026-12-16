import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { connectionById, linkOf } from "../adapters/connection-store.js";
import { itemIn, updateItem } from "../adapters/item-store.js";
import type { SyncItemRow } from "../adapters/item-store.js";
import { codingIdsOfMovement, markCodingsReady, markCodingsSynced } from "../adapters/coding-store.js";
import { SENT_STATES } from "../domain/rules.js";
import { DIRECT_PROVIDERS } from "../domain/providers.js";
import { accountingPortOf } from "../port-of.js";
import { foundOr404 } from "./items.js";
import { parse } from "./parse.js";

const isSent = (state: string) => (SENT_STATES as readonly string[]).includes(state);

export const MarkSyncedBody = z.object({ itemIds: z.array(z.string()).min(1).max(500), reason: z.string().trim().min(1).max(500) }).strict();

/**
 * Mark as synced (4.3, with a reason): the person says the software already has these. Each id answers on its own;
 * an id already synced answers `conflict`; when every id is already synced the request answers 409 conflict.
 */
export async function markSynced(ctx: UseCaseContext, rawBody: unknown): Promise<{ id: string; results: Array<{ id: string; result: "marked" | "conflict" }> }> {
  const session = sessionOf(ctx);
  const body = parse(MarkSyncedBody, rawBody);
  const db = dbOf(ctx);
  // All ids are checked first, in one transaction: one id outside the caller's scope answers 404 and marks nothing.
  const results = await withTransaction(db, async (tx) => {
    const items = [];
    for (const id of [...new Set(body.itemIds)]) items.push(foundOr404(await itemIn(tx, session.entityIds, id, true)));
    const out: Array<{ id: string; result: "marked" | "conflict" }> = [];
    for (const item of items) {
      if (isSent(item.state)) {
        out.push({ id: item.id, result: "conflict" });
        continue;
      }
      await updateItem(tx, item.id, { state: "marked_synced", error_message: `Marked as synced: ${body.reason}`, synced_at: ctx.ports.clock.now(), by: session.personId });
      await markCodingsSynced(tx, await codingIdsOfMovement(tx, item.entityId, item.subjectId), "marked", null, ctx.ports.clock.now());
      out.push({ id: item.id, result: "marked" });
    }
    return out;
  });
  if (results.every((r) => r.result === "conflict")) throw new ApiFailure("conflict", "every item is already synced");
  return { id: body.itemIds[0]!, results };
}

/**
 * Mark unsynced: puts the subject back to ready, ONLY when the software no longer holds the entry (read live, never
 * from the last read-back): while it does, 409 conflict, the item stays synced (SYNC-HR-14).
 */
export async function markUnsynced(ctx: UseCaseContext, itemId: string): Promise<SyncItemRow> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const item = foundOr404(await itemIn(db.pool, session.entityIds, itemId));
  if (!isSent(item.state) && item.state !== "deleted_in_software") throw new ApiFailure("conflict", `this item is ${item.state}, not synced`);
  if (item.remoteId !== null) {
    const conn = await connectionById(db.pool, item.connectionId);
    if (conn && DIRECT_PROVIDERS.has(conn.provider) && conn.state === "linked") {
      const states = await accountingPortOf(ctx.ports).readEntryState(await linkOf(db.pool, conn), [item.remoteId]);
      if (states[item.remoteId] !== "deleted") throw new ApiFailure("conflict", "the software still has this entry: delete or reverse it there first");
    }
  }
  await withTransaction(db, async (tx) => {
    await updateItem(tx, item.id, { state: "marked_unsynced", by: session.personId });
    await markCodingsReady(tx, item.entityId, [item.subjectId]);
  });
  return foundOr404(await itemIn(db.pool, session.entityIds, itemId));
}
