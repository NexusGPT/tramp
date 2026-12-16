import type { RemoteSupplier } from "../../../adapters/accounting/port.js";
import { newIdOf } from "./db.js";
import type { Db } from "./db.js";

export interface SupplierSyncCounts {
  matched: number;
  edited: number;
  waiting: number;
}

const compact = (iban: string) => iban.replace(/\s+/g, "").toUpperCase();
const LEGAL_FORMS = /\b(bvba|bv|nv|sa|srl|sprl|sas|sarl|gmbh|ltd|llc|inc|vzw|asbl)\b\.?/g;

/** A name for matching: lower case, legal forms, punctuation and repeated spaces taken out. */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(LEGAL_FORMS, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/**
 * The organisation's supplier a software supplier is, by name: the same name, else the ONE supplier whose name starts
 * with the software's name on a word boundary ("Delvaux Transport" → "Delvaux Transport & Logistique BVBA"). Two
 * candidates → none (a wrong match would move an IBAN to the wrong supplier's review). The supplier_link store holds no
 * remote id yet (handoff), so the name is the only key.
 */
export function matchSupplier<T extends { name: string }>(rows: readonly T[], remoteName: string): T | null {
  const key = nameKey(remoteName);
  if (key === "") return null;
  const same = rows.filter((r) => nameKey(r.name) === key);
  if (same.length === 1) return same[0]!;
  if (same.length > 1) return null;
  const starts = rows.filter((r) => nameKey(r.name).startsWith(`${key} `));
  return starts.length === 1 ? starts[0]! : null;
}

/**
 * Supplier edits read from the software (SYNC-10). The organisation's supplier of the same name takes them:
 * - an e-mail change flows in at once ("Supplier edits from the software flow in without review", review off by default);
 * - a bank account the supplier does not know ALWAYS waits as a pending supplier change for a finance lead
 *   ("A bank account change from the software always waits for review", whatever the setting; version 1 R-013):
 *   it never joins known_ibans and never becomes an approved bank account here (SYNC-HR-08).
 * A supplier the organisation does not have, or cannot tell apart, is left alone.
 */
export async function takeSupplierEdits(db: Db, organisationId: string, suppliers: readonly RemoteSupplier[]): Promise<SupplierSyncCounts> {
  const counts: SupplierSyncCounts = { matched: 0, edited: 0, waiting: 0 };
  const all = (await db.query(`SELECT id, name, email, known_ibans FROM supplier WHERE organisation_id = $1 ORDER BY id`, [organisationId])).rows as Array<{
    id: string;
    name: string;
    email: string | null;
    known_ibans: string[] | null;
  }>;
  for (const s of suppliers) {
    const row = matchSupplier(all, s.name);
    if (!row) continue;
    counts.matched += 1;
    if (s.email !== null && s.email !== row.email) {
      await db.query(`UPDATE supplier SET email = $2 WHERE id = $1 AND organisation_id = $3`, [row.id, s.email, organisationId]);
      counts.edited += 1;
    }
    if (s.iban === null) continue;
    const iban = compact(s.iban);
    if ((row.known_ibans ?? []).map(compact).includes(iban)) continue;
    const pending = await db.query(
      `SELECT 1 FROM supplier_change WHERE organisation_id = $1 AND supplier_id = $2 AND source = 'accounting' AND state = 'pending' AND fields::text LIKE '%' || $3 || '%'`,
      [organisationId, row.id, iban],
    );
    if ((pending.rowCount ?? 0) > 0) continue;
    await db.query(
      `INSERT INTO supplier_change (id, organisation_id, supplier_id, kind, fields, source, requested_by, state) VALUES ($1, $2, $3, 'edit', $4::jsonb, 'accounting', NULL, 'pending')`,
      [newIdOf("sch"), organisationId, row.id, JSON.stringify([{ field: "iban", old: null, new: iban }])],
    );
    counts.waiting += 1;
  }
  return counts;
}
