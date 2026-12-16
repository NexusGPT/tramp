import type pg from "pg";

/**
 * The `supplier` record (version 1's table, extended by vendors.md:299). Every query names the organisation: a
 * supplier belongs to one organisation, never to an entity. Rows are read with `SELECT *` (version 1's columns and
 * the extension of migration 0004); writes name only the columns of WRITABLE (never a request's key).
 */
export interface SupplierRow {
  id: string;
  organisation_id: string;
  name: string;
  email: string | null;
  email_domains: string[];
  known_ibans: string[];
  [extended: string]: unknown;
}

const WRITABLE = new Set([
  "name", "email", "email_domains", "known_ibans", "status", "kind", "national_number", "vat_number",
  "payment_terms_days", "default_entity_id", "held_by", "held_at", "hold_reason",
]);
type Writable = Record<string, unknown>;

function columns(values: Writable): string[] {
  const cols = Object.keys(values);
  for (const c of cols) if (!WRITABLE.has(c)) throw new Error(`supplier-store: ${c} is not a writable supplier column`);
  return cols;
}

/** One supplier of the organisation; `lock` holds its row until the caller's transaction ends (FOR UPDATE). */
export async function getSupplierRow(db: pg.Pool | pg.PoolClient, organisationId: string, id: string, lock = false): Promise<SupplierRow | null> {
  const r = await db.query<SupplierRow>(`SELECT * FROM supplier WHERE id = $1 AND organisation_id = $2${lock ? " FOR UPDATE" : ""}`, [id, organisationId]);
  return r.rows[0] ?? null;
}

/** One page of the organisation's suppliers by name (SUP-01), `search` on the name, the email or the VAT number. */
export async function listSupplierRows(pool: pg.Pool, organisationId: string, q: { search: string | null; after: string | null; limit: number; hasVat: boolean }): Promise<SupplierRow[]> {
  const like = q.search === null ? null : `%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const vat = q.hasVat ? " OR vat_number ILIKE $2" : "";
  const r = await pool.query<SupplierRow>(
    `SELECT * FROM supplier WHERE organisation_id = $1 AND ($2::text IS NULL OR name ILIKE $2 OR email ILIKE $2${vat})
       AND ($3::text IS NULL OR (name, id) > (SELECT name, id FROM supplier WHERE id = $3 AND organisation_id = $1))
     ORDER BY name, id LIMIT $4`,
    [organisationId, like, q.after, q.limit],
  );
  return r.rows;
}

export async function insertSupplier(db: pg.Pool | pg.PoolClient, row: { id: string; organisationId: string } & Writable): Promise<void> {
  const { id, organisationId, ...values } = row;
  const cols = columns(values);
  const params = [id, organisationId, ...cols.map((c) => values[c])];
  await db.query(
    `INSERT INTO supplier (id, organisation_id${cols.map((c) => `, ${c}`).join("")}) VALUES ($1, $2${cols.map((_c, i) => `, $${i + 3}`).join("")})`,
    params,
  );
}

/** Changes the named columns of one supplier of the organisation; answers false when no such supplier. */
export async function updateSupplier(db: pg.Pool | pg.PoolClient, organisationId: string, id: string, values: Writable): Promise<boolean> {
  const cols = columns(values);
  if (cols.length === 0) return true;
  const set = cols.map((c, i) => `${c} = $${i + 3}`).join(", ");
  const r = await db.query(`UPDATE supplier SET ${set} WHERE id = $1 AND organisation_id = $2`, [id, organisationId, ...cols.map((c) => values[c])]);
  return r.rowCount === 1;
}

/** How many records of other stores point at a supplier (a supplier with any of them is never deleted, SUP-19). */
export async function supplierUses(pool: pg.Pool, id: string): Promise<number> {
  const r = await pool.query<{ n: string }>(
    `SELECT (SELECT count(*) FROM bill WHERE supplier_id = $1) + (SELECT count(*) FROM contract WHERE supplier_id = $1)
          + (SELECT count(*) FROM supplier_change WHERE supplier_id = $1) + (SELECT count(*) FROM supplier_form WHERE supplier_id = $1) AS n`,
    [id],
  );
  return Number(r.rows[0]?.n ?? 0);
}

/** Removes a supplier with no other record pointing at it, with its own contacts and accounts. */
export async function deleteSupplierRow(client: pg.PoolClient, organisationId: string, id: string): Promise<boolean> {
  for (const t of ["supplier_contact", "supplier_bank_account", "supplier_duplicate"]) {
    const col = t === "supplier_duplicate" ? "first_supplier_id = $1 OR second_supplier_id" : "supplier_id";
    await client.query(`DELETE FROM ${t} WHERE organisation_id = $2 AND (${col} = $1)`, [id, organisationId]);
  }
  const r = await client.query(`DELETE FROM supplier WHERE id = $1 AND organisation_id = $2`, [id, organisationId]);
  return r.rowCount === 1;
}

/**
 * A decided creation moves the supplier out of `pending` ONLY: the status is checked in the same statement that
 * changes it (the row is locked while it is read), so a hold placed meanwhile, or any other status, stays as it is.
 */
export async function settlePending(db: pg.Pool | pg.PoolClient, organisationId: string, supplierId: string, to: "active" | "inactive"): Promise<boolean> {
  const r = await db.query(`UPDATE supplier SET status = $3 WHERE id = $1 AND organisation_id = $2 AND status = 'pending'`, [supplierId, organisationId, to]);
  return r.rowCount === 1;
}
