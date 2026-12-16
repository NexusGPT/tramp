import type pg from "pg";

/**
 * The wrong-code count and lock of one supplier form (vendors.md answerSupplierForm: "lockout as C13"). It is kept in
 * version 1's `sign_in_lockout` (the C13 and C14 store), under the key `supplier-form:<form id>`: a key no email
 * address can take (it has no @), so a form's lock never touches a person's sign-in. Read FOR UPDATE inside the
 * caller's transaction, so two tries at once count twice.
 */
const keyOf = (formId: string): string => `supplier-form:${formId}`;

export interface FormLock {
  wrongCodes: number;
  lockedUntil: string | null;
}

export async function lockOf(tx: pg.PoolClient, formId: string): Promise<FormLock> {
  await tx.query(`INSERT INTO sign_in_lockout (email) VALUES ($1) ON CONFLICT (email) DO NOTHING`, [keyOf(formId)]);
  const r = await tx.query<{ wrong_codes: number; locked_until: Date | null }>(`SELECT wrong_codes, locked_until FROM sign_in_lockout WHERE email = $1 FOR UPDATE`, [keyOf(formId)]);
  const row = r.rows[0];
  return { wrongCodes: row?.wrong_codes ?? 0, lockedUntil: row?.locked_until ? row.locked_until.toISOString() : null };
}

/** Writes the count after a wrong code, and the lock's end when it locks. */
export async function setWrong(tx: pg.PoolClient, formId: string, wrongCodes: number, at: string, lockedUntil: string | null): Promise<void> {
  await tx.query(`UPDATE sign_in_lockout SET wrong_codes = $2, last_wrong_at = $3, locked_until = $4 WHERE email = $1`, [keyOf(formId), wrongCodes, at, lockedUntil]);
}

/** A right code starts the count again. */
export async function clearLock(tx: pg.PoolClient, formId: string): Promise<void> {
  await tx.query(`DELETE FROM sign_in_lockout WHERE email = $1`, [keyOf(formId)]);
}

/** The end of the form's lock, without taking its row (a read for the code route); null when it is not locked. */
export async function lockedUntilOf(db: pg.Pool, formId: string): Promise<string | null> {
  const r = await db.query<{ locked_until: Date | null }>(`SELECT locked_until FROM sign_in_lockout WHERE email = $1`, [keyOf(formId)]);
  const until = r.rows[0]?.locked_until;
  return until ? until.toISOString() : null;
}
