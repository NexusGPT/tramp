import type { Db } from "./db.js";

/** The codings of a movement: on the movement itself and on its split lines. */
export async function codingIdsOfMovement(db: Db, entityId: string, movementId: string): Promise<string[]> {
  const r = await db.query(
    `SELECT id FROM coding WHERE entity_id = $1 AND (subject_id = $2 OR subject_id IN (SELECT id FROM movement_line WHERE movement_id = $2)) ORDER BY id`,
    [entityId, movementId],
  );
  return r.rows.map((x) => String(x.id));
}

/** Sets the codings of a subject synced (SYNC sets them through the coding area's rule: spec section 5, `coding`). */
export async function markCodingsSynced(db: Db, codingIds: readonly string[], how: "port" | "file" | "marked", ref: string | null, at: string): Promise<void> {
  await db.query(`UPDATE coding SET state = 'synced', synced_how = $2, sync_ref = $3, synced_at = $4, version = version + 1 WHERE id = ANY($1::text[])`, [codingIds, how, ref, at]);
}

/** Back to ready (Reset, Mark unsynced): the codings of these movements that are synced. */
export async function markCodingsReady(db: Db, entityId: string, movementIds: readonly string[]): Promise<void> {
  await db.query(
    `UPDATE coding SET state = 'ready', synced_how = NULL, sync_ref = NULL, synced_at = NULL, version = version + 1
      WHERE entity_id = $1 AND state = 'synced' AND (subject_id = ANY($2::text[]) OR subject_id IN (SELECT id FROM movement_line WHERE movement_id = ANY($2::text[])))`,
    [entityId, movementIds],
  );
}
