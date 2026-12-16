import { createHash } from "node:crypto";
import type pg from "pg";

/**
 * The same file twice (intake CS-1, bill-pay.md "already in tramp"): each stored document keeps the sha256 of its
 * bytes in document.sha256 (migration 0004, with the index document_entity_sha256_idx on (entity_id, sha256)).
 * A database still at 0003 has no such column: the writer checks once per pool and then writes nothing.
 */
type Q = Pick<pg.Pool | pg.PoolClient, "query">;

/** The lowercase hex sha256 of a file's bytes (64 characters, the column's CHECK). */
export function fileSha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const known = new WeakMap<object, Promise<boolean>>();
/** True when document.sha256 exists on this pool's database; asked once per pool. */
export function hasDocumentSha256(pool: pg.Pool): Promise<boolean> {
  let found = known.get(pool);
  if (found === undefined) {
    found = pool
      .query<{ n: string }>(`SELECT count(*) AS n FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'document' AND column_name = 'sha256'`)
      .then((r) => Number(r.rows[0]?.n ?? 0) === 1);
    known.set(pool, found);
  }
  return found;
}

/** Stores the hash on a document just written (no-op at 0003). */
export async function recordDocumentSha256(pool: pg.Pool, input: { documentId: string; sha256: string }): Promise<void> {
  if (!(await hasDocumentSha256(pool))) return;
  await pool.query(`UPDATE document SET sha256 = $1 WHERE id = $2`, [input.sha256, input.documentId]);
}

/** The documents of these entities holding the same bytes, oldest first; [] at 0003. */
export async function documentsWithSha256(pool: pg.Pool, q: Q, input: { entityIds: readonly string[]; sha256: string }): Promise<Array<{ id: string; entityId: string }>> {
  if (!(await hasDocumentSha256(pool))) return [];
  const r = await q.query<{ id: string; entity_id: string }>(
    `SELECT id, entity_id FROM document WHERE entity_id = ANY($1::text[]) AND sha256 = $2 ORDER BY created_at, id`,
    [input.entityIds, input.sha256],
  );
  return r.rows.map((row) => ({ id: row.id, entityId: row.entity_id }));
}
