import type pg from "pg";

type Db = pg.Pool | pg.PoolClient;

/** One `contract` row (vendors.md:311). A contract belongs to one entity: every read filters on the reader's entities. */
export interface ContractRow {
  id: string;
  supplierId: string;
  entityId: string;
  name: string;
  totalCents: number;
  totalCurrency: string;
  startOn: string;
  endOn: string | null;
  lastDateToAct: string | null;
  autoRenew: boolean;
  billingRhythm: string | null;
  status: string;
  renewalStatus: string | null;
  snoozedUntil: string | null;
  renewsContractId: string | null;
  mergedIntoId: string | null;
  source: string;
}

const SELECT = `SELECT id, supplier_id AS "supplierId", entity_id AS "entityId", name, total_cents::bigint::float8 AS "totalCents", total_currency AS "totalCurrency",
  to_char(start_on, 'YYYY-MM-DD') AS "startOn", to_char(end_on, 'YYYY-MM-DD') AS "endOn", to_char(last_date_to_act, 'YYYY-MM-DD') AS "lastDateToAct",
  auto_renew AS "autoRenew", billing_rhythm AS "billingRhythm", status, renewal_status AS "renewalStatus", snoozed_until::text AS "snoozedUntil",
  renews_contract_id AS "renewsContractId", merged_into_id AS "mergedIntoId", source FROM contract`;

export async function insertContract(db: Db, c: ContractRow & { organisationId: string }): Promise<void> {
  await db.query(
    `INSERT INTO contract (id, organisation_id, supplier_id, entity_id, name, total_cents, total_currency, start_on, end_on, last_date_to_act,
       auto_renew, billing_rhythm, status, renewal_status, renews_contract_id, source)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
    [c.id, c.organisationId, c.supplierId, c.entityId, c.name, c.totalCents, c.totalCurrency, c.startOn, c.endOn, c.lastDateToAct,
      c.autoRenew, c.billingRhythm, c.status, c.renewalStatus, c.renewsContractId, c.source],
  );
}

/** A contract of the organisation inside the reader's entities; null otherwise (the caller answers not_found). */
export async function getContractRow(db: Db, organisationId: string, entityIds: string[], id: string): Promise<ContractRow | null> {
  const r = await db.query<ContractRow>(`${SELECT} WHERE organisation_id = $1 AND entity_id = ANY($2::text[]) AND id = $3`, [organisationId, entityIds, id]);
  return r.rows[0] ?? null;
}

export async function listContractRows(db: Db, organisationId: string, entityIds: string[], q: { supplierId: string | null; entityId: string | null }): Promise<ContractRow[]> {
  const r = await db.query<ContractRow>(
    `${SELECT} WHERE organisation_id = $1 AND entity_id = ANY($2::text[]) AND ($3::text IS NULL OR supplier_id = $3)
       AND ($4::text IS NULL OR entity_id = $4) ORDER BY end_on NULLS LAST, id LIMIT 500`,
    [organisationId, entityIds, q.supplierId, q.entityId],
  );
  return r.rows;
}

const COLUMN: Record<string, string> = {
  name: "name", totalCents: "total_cents", totalCurrency: "total_currency", startOn: "start_on", endOn: "end_on", lastDateToAct: "last_date_to_act",
  autoRenew: "auto_renew", billingRhythm: "billing_rhythm", status: "status", renewalStatus: "renewal_status", snoozedUntil: "snoozed_until", mergedIntoId: "merged_into_id",
};

export async function updateContract(db: Db, organisationId: string, id: string, v: Partial<ContractRow>): Promise<void> {
  const keys = Object.keys(v).filter((k) => k in COLUMN);
  if (keys.length === 0) return;
  const set = keys.map((k, i) => `${COLUMN[k]} = $${i + 3}`).join(", ");
  await db.query(`UPDATE contract SET ${set} WHERE organisation_id = $1 AND id = $2`, [organisationId, id, ...keys.map((k) => v[k as keyof ContractRow])]);
}

/** Deletes a contract with its lines, links, terms and briefs (its files stay on the supplier). */
export async function deleteContractRow(db: Db, organisationId: string, id: string): Promise<void> {
  for (const t of ["contract_line", "contract_link", "contract_term", "renewal_brief"]) await db.query(`DELETE FROM ${t} WHERE organisation_id = $1 AND contract_id = $2`, [organisationId, id]);
  await db.query(`UPDATE supplier_file SET contract_id = NULL WHERE organisation_id = $1 AND contract_id = $2`, [organisationId, id]);
  await db.query(`UPDATE contract SET renews_contract_id = NULL WHERE organisation_id = $1 AND renews_contract_id = $2`, [organisationId, id]);
  await db.query(`DELETE FROM contract WHERE organisation_id = $1 AND id = $2`, [organisationId, id]);
}

/** The contracts in scope of an id path parameter (scope resolver of {contractId}). */
export async function contractInScope(db: Db, organisationId: string, entityIds: string[], id: string): Promise<boolean> {
  const r = await db.query(`SELECT 1 FROM contract WHERE id = $1 AND organisation_id = $2 AND entity_id = ANY($3::text[])`, [id, organisationId, entityIds]);
  return (r.rowCount ?? 0) > 0;
}
