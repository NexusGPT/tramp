import { createHash } from "node:crypto";
import type { CoreDatabase } from "../../../core/index.js";
import type { FilesPort } from "../../../ports/index.js";

/** One item that holds a file (APP-09): its kind, id, entity, date, amount and label. */
export interface DocumentUse { subjectType: "movement" | "expense" | "bill"; subjectId: string; entityId: string; date: string; amount: { cents: number; currency: string }; label: string }

/**
 * The SHA-256 of a stored file, read through the files port (disk, database or S3: whichever this copy uses).
 * A file key never changes its bytes, so a hash is kept per key for the life of the process.
 */
const hashes = new Map<string, string>();
export function fileHasher(files: Pick<FilesPort, "get">): (key: string) => Promise<string | null> {
  return async (key) => {
    const known = hashes.get(key);
    if (known !== undefined) return known;
    try {
      const h = createHash("sha256").update(await files.get(key)).digest("hex");
      hashes.set(key, h);
      return h;
    } catch {
      return null;
    }
  };
}

type Uses = { kind: DocumentUse["subjectType"]; id: string; entity_id: string; day: string; cents: string; currency: string; label: string };
const USES_SQL = `
WITH held AS (SELECT DISTINCT p.movement_id FROM pair p WHERE p.document_id = ANY($1) AND p.state IN ('sure', 'confirmed'))
SELECT 'movement' AS kind, m.id, m.entity_id, to_char(m.date, 'YYYY-MM-DD') AS day, m.amount_cents AS cents, m.amount_currency AS currency, m.counterparty AS label
  FROM movement m JOIN held h ON h.movement_id = m.id WHERE m.entity_id = ANY($2)
UNION ALL
SELECT 'expense', x.id, m.entity_id, to_char(m.date, 'YYYY-MM-DD'), m.amount_cents, m.amount_currency, m.counterparty
  FROM expense x JOIN movement m ON m.id = x.movement_id JOIN held h ON h.movement_id = m.id WHERE m.entity_id = ANY($2)
UNION ALL
SELECT 'bill', b.id, b.entity_id, to_char(b.issued_on, 'YYYY-MM-DD'), b.total_cents, b.total_currency, s.name
  FROM bill b JOIN supplier s ON s.id = b.supplier_id WHERE b.id = ANY($3) AND b.entity_id = ANY($2)
ORDER BY day DESC, id`;

/**
 * Every movement, expense and bill in the caller's entities that holds the same file as one document: "same" means
 * the same SHA-256 of the stored bytes, so a file sent twice is found under both documents. A movement holds a
 * file through a pair that is sure or confirmed; an expense through its movement's pair; a bill through its own
 * file. Pay-backs hold no document link yet (reimbursements.md; reported in the handoff).
 * null: the document is absent or outside the caller's entities (the caller answers 404).
 */
export async function documentUses(db: CoreDatabase, hashOf: (key: string) => Promise<string | null>, q: { documentId: string; entityIds: readonly string[] }): Promise<DocumentUse[] | null> {
  const scope = [...q.entityIds];
  if (scope.length === 0) return null;
  const target = (await db.pool.query<{ file_key: string }>("SELECT file_key FROM document WHERE id = $1 AND entity_id = ANY($2)", [q.documentId, scope])).rows[0];
  if (target === undefined) return null;
  const h = await hashOf(target.file_key);
  if (h === null) return [];
  const docs = (await db.pool.query<{ id: string; key: string }>("SELECT id, file_key AS key FROM document WHERE entity_id = ANY($1)", [scope])).rows;
  const bills = (await db.pool.query<{ id: string; key: string }>("SELECT id, file_key AS key FROM bill WHERE entity_id = ANY($1)", [scope])).rows;
  const same = async (rows: Array<{ id: string; key: string }>) => (await Promise.all(rows.map(async (r) => ((await hashOf(r.key)) === h ? r.id : null)))).filter((id): id is string => id !== null);
  const rows = (await db.pool.query<Uses>(USES_SQL, [await same(docs), scope, await same(bills)])).rows;
  return rows.map((r) => ({ subjectType: r.kind, subjectId: r.id, entityId: r.entity_id, date: r.day, amount: { cents: Number(r.cents), currency: r.currency }, label: r.label }));
}
