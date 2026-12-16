import type { AccountingPort } from "../../../adapters/accounting/port.js";
import type { CoreDatabase } from "../../../core/index.js";
import { connectionById, linkOf } from "../adapters/connection-store.js";
import { updateItem } from "../adapters/item-store.js";

/** docs/spec/accounting-sync.md section 7: READ_BACK_EVERY_HOURS. */
export const READ_BACK_EVERY_HOURS = 24;

/**
 * Reads back the synced entries not checked for a day: an entry the software no longer holds becomes
 * `deleted_in_software` (SYNC-09, To do kind `deleted_in_software`). A software that cannot say is left alone.
 * Returns how many items it marked.
 */
export async function readBack(db: CoreDatabase, port: AccountingPort, now: string): Promise<number> {
  const due = await db.pool.query(
    `SELECT id, connection_id, remote_id FROM sync_item
      WHERE state = 'synced' AND remote_id IS NOT NULL AND (read_back_at IS NULL OR read_back_at < $1::timestamptz - make_interval(hours => $2))
      ORDER BY connection_id, id LIMIT 5000`,
    [now, READ_BACK_EVERY_HOURS],
  );
  const byConnection = new Map<string, Array<{ id: string; remoteId: string }>>();
  for (const r of due.rows) byConnection.set(String(r.connection_id), [...(byConnection.get(String(r.connection_id)) ?? []), { id: String(r.id), remoteId: String(r.remote_id) }]);
  let marked = 0;
  for (const [connectionId, items] of byConnection) {
    const conn = await connectionById(db.pool, connectionId);
    if (!conn || conn.state !== "linked" || !conn.isActive) continue;
    const states = await port.readEntryState(await linkOf(db.pool, conn), items.map((i) => i.remoteId)).catch(() => null);
    if (states === null) continue;
    for (const item of items) {
      const deleted = states[item.remoteId] === "deleted";
      await updateItem(db.pool, item.id, deleted ? { state: "deleted_in_software", read_back_at: now } : { read_back_at: now });
      if (deleted) marked += 1;
    }
  }
  return marked;
}
