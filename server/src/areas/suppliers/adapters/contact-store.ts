import type pg from "pg";

type Db = pg.Pool | pg.PoolClient;

/** One `supplier_contact` row (vendors.md:300): several per supplier, exactly one default when any exists (SUP-04). */
export interface ContactRow {
  id: string;
  supplierId: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  isDefault: boolean;
  source: string;
  learnedFromId: string | null;
  confirmed: boolean;
}

const SELECT = `SELECT id, supplier_id AS "supplierId", name, email, phone, is_default AS "isDefault", source,
  learned_from_id AS "learnedFromId", confirmed FROM supplier_contact`;

export async function contactsOf(db: Db, organisationId: string, supplierId: string, lock = false): Promise<ContactRow[]> {
  const r = await db.query<ContactRow>(`${SELECT} WHERE organisation_id = $1 AND supplier_id = $2 ORDER BY is_default DESC, id${lock ? " FOR UPDATE" : ""}`, [organisationId, supplierId]);
  return r.rows;
}

export async function insertContact(db: Db, c: ContactRow & { organisationId: string }): Promise<void> {
  await db.query(
    `INSERT INTO supplier_contact (id, organisation_id, supplier_id, name, email, phone, is_default, source, learned_from_id, confirmed)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [c.id, c.organisationId, c.supplierId, c.name, c.email, c.phone, c.isDefault, c.source, c.learnedFromId, c.confirmed],
  );
}

export async function updateContact(db: Db, organisationId: string, id: string, v: Partial<Pick<ContactRow, "name" | "email" | "phone" | "isDefault">>): Promise<void> {
  const map: Record<string, string> = { name: "name", email: "email", phone: "phone", isDefault: "is_default" };
  const keys = Object.keys(v).filter((k) => k in map);
  if (keys.length === 0) return;
  const set = keys.map((k, i) => `${map[k]} = $${i + 3}`).join(", ");
  await db.query(`UPDATE supplier_contact SET ${set} WHERE organisation_id = $1 AND id = $2`, [organisationId, id, ...keys.map((k) => v[k as keyof typeof v])]);
}

/** Makes no contact of the supplier the default (before another becomes it, in the same transaction). */
export async function clearDefault(db: Db, organisationId: string, supplierId: string): Promise<void> {
  await db.query(`UPDATE supplier_contact SET is_default = false WHERE organisation_id = $1 AND supplier_id = $2 AND is_default`, [organisationId, supplierId]);
}

export async function deleteContact(db: Db, organisationId: string, id: string): Promise<void> {
  await db.query(`DELETE FROM supplier_contact WHERE organisation_id = $1 AND id = $2`, [organisationId, id]);
}

/** Keeps `supplier.email` equal to the default contact's email (vendors.md section 5). */
export async function syncSupplierEmail(db: Db, organisationId: string, supplierId: string): Promise<void> {
  await db.query(
    `UPDATE supplier SET email = (SELECT email FROM supplier_contact WHERE organisation_id = $1 AND supplier_id = $2 AND is_default LIMIT 1)
      WHERE id = $2 AND organisation_id = $1`,
    [organisationId, supplierId],
  );
}
