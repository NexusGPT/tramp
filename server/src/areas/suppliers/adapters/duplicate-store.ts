import type pg from "pg";

type Db = pg.Pool | pg.PoolClient;

/** One `supplier_duplicate` row (vendors.md:310): two suppliers of ONE organisation proposed as the same (SUP-21). */
export interface DuplicateRow {
  id: string;
  firstSupplierId: string | null;
  secondSupplierId: string;
  reasons: string[];
  confidence: number | null;
  state: "open" | "merged" | "ignored";
}

const SELECT = `SELECT id, first_supplier_id AS "firstSupplierId", second_supplier_id AS "secondSupplierId", COALESCE(reasons, '{}') AS reasons,
  confidence, state FROM supplier_duplicate`;

export async function insertDuplicate(db: Db, d: DuplicateRow & { organisationId: string }): Promise<void> {
  await db.query(
    `INSERT INTO supplier_duplicate (id, organisation_id, first_supplier_id, second_supplier_id, reasons, confidence, state) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [d.id, d.organisationId, d.firstSupplierId, d.secondSupplierId, d.reasons, d.confidence, d.state],
  );
}

export async function listDuplicates(db: Db, organisationId: string, state: string | null): Promise<DuplicateRow[]> {
  const r = await db.query<DuplicateRow>(`${SELECT} WHERE organisation_id = $1 AND ($2::text IS NULL OR state = $2) ORDER BY id LIMIT 500`, [organisationId, state]);
  return r.rows;
}

export async function getDuplicate(db: Db, organisationId: string, id: string, lock = false): Promise<DuplicateRow | null> {
  const r = await db.query<DuplicateRow>(`${SELECT} WHERE organisation_id = $1 AND id = $2${lock ? " FOR UPDATE" : ""}`, [organisationId, id]);
  return r.rows[0] ?? null;
}

export async function setDuplicateState(db: Db, organisationId: string, id: string, to: DuplicateRow["state"]): Promise<boolean> {
  const r = await db.query(`UPDATE supplier_duplicate SET state = $3 WHERE organisation_id = $1 AND id = $2 AND state = 'open'`, [organisationId, id, to]);
  return r.rowCount === 1;
}

/**
 * Suppliers of the organisation that look like `s` (SUP-21): the same email domain, a shared known IBAN, or the same
 * name once legal forms and punctuation are dropped. Answers each match with its reasons.
 */
export async function lookAlikes(db: Db, organisationId: string, s: { id: string; nameKey: string; domains: string[]; ibans: string[] }): Promise<Array<{ id: string; reasons: string[] }>> {
  const r = await db.query<{ id: string; name: string; email_domains: string[]; known_ibans: string[] }>(
    `SELECT id, name, email_domains, known_ibans FROM supplier WHERE organisation_id = $1 AND id <> $2`,
    [organisationId, s.id],
  );
  const out: Array<{ id: string; reasons: string[] }> = [];
  const squash = (x: string) => x.replace(/\s+/g, "").toUpperCase();
  for (const o of r.rows) {
    const reasons: string[] = [];
    if (o.known_ibans.some((k) => s.ibans.map(squash).includes(squash(k)))) reasons.push("iban");
    if (o.email_domains.some((d) => s.domains.includes(d.toLowerCase()))) reasons.push("email_domain");
    if (nameKey(o.name) === s.nameKey && s.nameKey.length > 0) reasons.push("name_ai");
    if (reasons.length > 0) out.push({ id: o.id, reasons });
  }
  return out;
}

const LEGAL_FORMS = /\b(bvba|bv|sprl|srl|sa|nv|sas|sarl|gmbh|ltd|llc|inc|asbl|vzw|scrl|cvba)\b/g;

/** A name reduced for comparison: lowercase letters and digits, without legal forms ("Delvaux … BVBA" = "Delvaux …"). */
export function nameKey(name: string): string {
  return name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(LEGAL_FORMS, " ").replace(/[^a-z0-9]+/g, "");
}
