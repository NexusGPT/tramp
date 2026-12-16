import type pg from "pg";

type Db = pg.Pool | pg.PoolClient;

/** One field of a change: what it was and what it becomes (vendors.md:309, `fields` jsonb). */
export interface ChangeField {
  field: string;
  old: unknown;
  new: unknown;
}

/** One `supplier_change` row: every new supplier and every edit of a payment or tax field waits here (SUP-28, SUP-30). */
export interface ChangeRow {
  id: string;
  supplierId: string | null;
  kind: "create" | "edit";
  fields: ChangeField[];
  source: "person" | "form" | "import" | "bill" | "accounting";
  requestedBy: string | null;
  state: "pending" | "approved" | "rejected" | "cancelled";
}

const SELECT = `SELECT id, supplier_id AS "supplierId", kind, fields, source, requested_by AS "requestedBy", state FROM supplier_change`;

export async function insertChange(db: Db, c: ChangeRow & { organisationId: string }): Promise<void> {
  await db.query(
    `INSERT INTO supplier_change (id, organisation_id, supplier_id, kind, fields, source, requested_by, state) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [c.id, c.organisationId, c.supplierId, c.kind, JSON.stringify(c.fields), c.source, c.requestedBy, c.state],
  );
}

export async function getChange(db: Db, organisationId: string, id: string, forUpdate = false): Promise<ChangeRow | null> {
  const r = await db.query<ChangeRow>(`${SELECT} WHERE organisation_id = $1 AND id = $2${forUpdate ? " FOR UPDATE" : ""}`, [organisationId, id]);
  return r.rows[0] ?? null;
}

export async function listChanges(db: Db, organisationId: string, q: { state: string | null; supplierId: string | null }): Promise<ChangeRow[]> {
  const r = await db.query<ChangeRow>(
    `${SELECT} WHERE organisation_id = $1 AND ($2::text IS NULL OR state = $2) AND ($3::text IS NULL OR supplier_id = $3) ORDER BY id LIMIT 500`,
    [organisationId, q.state, q.supplierId],
  );
  return r.rows;
}

/** Decides a pending change; false when it was no longer pending (decided by someone else first). */
export async function decideChange(db: Db, organisationId: string, id: string, to: "approved" | "rejected"): Promise<boolean> {
  const r = await db.query(`UPDATE supplier_change SET state = $3 WHERE organisation_id = $1 AND id = $2 AND state = 'pending'`, [organisationId, id, to]);
  return r.rowCount === 1;
}

/**
 * The bank account a change proposes, when it proposes one: field `bank_account` with {accountId, iban} (this part),
 * or field `iban` with the new IBAN as text (the demo seed's `sch_dtiban01`), whose account id is then looked up.
 */
export function accountOfChange(c: ChangeRow): { accountId: string | null; iban: string } | null {
  for (const f of c.fields) {
    if (f.field === "iban" && typeof f.new === "string") return { accountId: null, iban: f.new };
    const v = f.field === "bank_account" ? (f.new as { accountId?: unknown; iban?: unknown } | null) : null;
    if (v && typeof v.accountId === "string" && typeof v.iban === "string") return { accountId: v.accountId, iban: v.iban };
  }
  return null;
}
