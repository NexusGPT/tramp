import type pg from "pg";

type Db = pg.Pool | pg.PoolClient;

/** One `supplier_bank_account` row (vendors.md:301). */
export interface AccountRow {
  id: string;
  supplierId: string;
  iban: string;
  holderName: string | null;
  bic: string | null;
  state: "pending" | "approved" | "known" | "archived";
  source: string;
  firstPaidOn: string | null;
  lastPaidOn: string | null;
  firstPaidMovementId: string | null;
}

const SELECT = `SELECT id, supplier_id AS "supplierId", iban, holder_name AS "holderName", bic, state, source,
  to_char(first_paid_on, 'YYYY-MM-DD') AS "firstPaidOn", to_char(last_paid_on, 'YYYY-MM-DD') AS "lastPaidOn",
  first_paid_movement_id AS "firstPaidMovementId" FROM supplier_bank_account`;

export async function accountsOf(db: Db, organisationId: string, supplierId: string): Promise<AccountRow[]> {
  const r = await db.query<AccountRow>(`${SELECT} WHERE organisation_id = $1 AND supplier_id = $2 ORDER BY id`, [organisationId, supplierId]);
  return r.rows;
}

export async function getAccount(db: Db, organisationId: string, supplierId: string, id: string): Promise<AccountRow | null> {
  const r = await db.query<AccountRow>(`${SELECT} WHERE organisation_id = $1 AND supplier_id = $2 AND id = $3`, [organisationId, supplierId, id]);
  return r.rows[0] ?? null;
}

export async function insertAccount(db: Db, a: { id: string; organisationId: string; supplierId: string; iban: string; holderName: string | null; bic: string | null; state: AccountRow["state"]; source: string }): Promise<void> {
  await db.query(
    `INSERT INTO supplier_bank_account (id, organisation_id, supplier_id, iban, holder_name, bic, state, source, holder_check)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'not_checked')`,
    [a.id, a.organisationId, a.supplierId, a.iban, a.holderName, a.bic, a.state, a.source],
  );
}

/** Moves an account from one of `from` to `to`; answers false when it was in no such state (a race lost). */
export async function setAccountState(db: Db, organisationId: string, id: string, from: readonly AccountRow["state"][], to: AccountRow["state"]): Promise<boolean> {
  const r = await db.query(`UPDATE supplier_bank_account SET state = $3 WHERE organisation_id = $1 AND id = $2 AND state = ANY($4::text[])`, [organisationId, id, to, from]);
  return r.rowCount === 1;
}

/**
 * Rule L1: the account is SEEN paid. Sets it `known` with its first paid date and movement (kept when already
 * set) and adds its IBAN to `known_ibans` in the same write (vendors.md section 5: kept equal).
 */
export async function markKnown(db: Db, a: { organisationId: string; supplierId: string; id: string; iban: string; paidOn: string; movementId: string }): Promise<void> {
  await db.query(
    `UPDATE supplier_bank_account SET state = 'known', first_paid_on = COALESCE(first_paid_on, $3::date),
            first_paid_movement_id = COALESCE(first_paid_movement_id, $4), last_paid_on = GREATEST(COALESCE(last_paid_on, $3::date), $3::date)
      WHERE organisation_id = $1 AND id = $2`,
    [a.organisationId, a.id, a.paidOn, a.movementId],
  );
  await db.query(
    `UPDATE supplier SET known_ibans = array_append(known_ibans, $3)
      WHERE id = $1 AND organisation_id = $2 AND NOT EXISTS (SELECT 1 FROM unnest(known_ibans) k WHERE upper(replace(k, ' ', '')) = upper(replace($3, ' ', '')))`,
    [a.supplierId, a.organisationId, a.iban],
  );
}

/** Takes an archived account's IBAN out of `known_ibans` (kept equal to the `known` rows). */
export async function dropKnownIban(db: Db, organisationId: string, supplierId: string, iban: string): Promise<void> {
  await db.query(
    `UPDATE supplier SET known_ibans = ARRAY(SELECT k FROM unnest(known_ibans) k WHERE upper(replace(k, ' ', '')) <> upper(replace($3, ' ', '')))
      WHERE id = $1 AND organisation_id = $2`,
    [supplierId, organisationId, iban],
  );
}

/** True when the supplier already holds this IBAN: a live account row, or an entry of version 1's `known_ibans`. */
export async function holdsIban(db: Db, organisationId: string, supplierId: string, iban: string): Promise<boolean> {
  const r = await db.query(
    `SELECT 1 FROM supplier s WHERE s.id = $1 AND s.organisation_id = $2 AND (
       EXISTS (SELECT 1 FROM unnest(s.known_ibans) k WHERE upper(replace(k, ' ', '')) = upper(replace($3, ' ', '')))
       OR EXISTS (SELECT 1 FROM supplier_bank_account a WHERE a.supplier_id = s.id AND a.state <> 'archived' AND upper(replace(a.iban, ' ', '')) = upper(replace($3, ' ', ''))))`,
    [supplierId, organisationId, iban],
  );
  return (r.rowCount ?? 0) > 0;
}
