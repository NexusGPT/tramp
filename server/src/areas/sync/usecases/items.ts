import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { activeConnectionOf } from "../adapters/connection-store.js";
import { listItems } from "../adapters/item-store.js";
import type { SyncItemRow } from "../adapters/item-store.js";
import { FILE_PROVIDERS } from "../domain/providers.js";
import { parse } from "./parse.js";
import { readyRowsOf } from "./ready-rows.js";
import type { BlockedRow, ReadyRow } from "./ready-rows.js";

const ITEM_STATES = ["ready", "queued", "synced", "failed", "exported", "marked_synced", "marked_unsynced", "deleted_in_software", "skipped"] as const;
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date YYYY-MM-DD");

export const ListSyncItemsQuery = z
  .object({
    entityId: z.string().optional(),
    state: z.enum(ITEM_STATES).optional(),
    subjectKind: z.string().optional(),
    from: Day.optional(),
    to: Day.optional(),
  })
  .strict();

/**
 * listSyncItems (4.3): the tabs Failed, Synced, Skipped read the sync log; the tab Ready (state=ready) lists the subjects
 * whose codings are ready and that are on no other tab, and, on a file connection, names in `blocked` the rows a
 * required field keeps out (SYNC-24). Every row is inside the caller's entities: another entity's id answers not_found
 * before this runs (core scope check of entityId), so another organisation never sees an empty list instead (SYNC-HR-05).
 */
export async function listSyncItems(ctx: UseCaseContext, rawQuery: unknown): Promise<{ items: Array<SyncItemRow | ReadyRow>; blocked: BlockedRow[] }> {
  const session = sessionOf(ctx);
  const q = parse(ListSyncItemsQuery, rawQuery ?? {});
  const entityIds = q.entityId ? [q.entityId] : session.entityIds;
  const db = dbOf(ctx).pool;
  if (q.state !== "ready") {
    const items = await listItems(db, { entityIds, ...(q.state ? { states: [q.state] } : {}), ...(q.subjectKind ? { subjectKind: q.subjectKind } : {}), ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}) });
    return { items, blocked: [] };
  }
  const items: ReadyRow[] = [];
  const blocked: BlockedRow[] = [];
  for (const entityId of entityIds) {
    const conn = await activeConnectionOf(db, entityId);
    const found = await readyRowsOf(db, entityId, { requireFields: conn !== null && FILE_PROVIDERS.has(conn.provider), ...(q.subjectKind ? { kind: q.subjectKind } : {}) });
    items.push(...found.rows.filter((r) => (!q.from || r.accountingDate >= q.from) && (!q.to || r.accountingDate <= q.to)));
    blocked.push(...found.blocked);
  }
  return { items, blocked };
}

/** A sync item of the caller's scope, or not_found. */
export function foundOr404<T>(value: T | null): T {
  if (value === null) throw new ApiFailure("not_found", "no such record");
  return value;
}
