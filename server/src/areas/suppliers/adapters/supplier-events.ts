import type pg from "pg";
import { newId } from "../../../core/ids.js";

type Db = pg.Pool | pg.PoolClient;

/**
 * This part's own rows of `event_log`, written in the caller's transaction when the fact must change with the write
 * (the core writes one more row per request after the answer). They are also what this part READS back:
 * - `supplier.held`: the status a supplier had before its hold (vendors.md:343, release returns to it);
 * - `supplier_form.code_sent`, `supplier_form.code_locked`: the form code's sends and locks (audit only).
 * Every row names the organisation; `detail` holds text only.
 */
export async function insertEvent(db: Db, e: { organisationId: string; personId: string | null; action: string; recordId: string; at: string; detail?: Record<string, string> }): Promise<void> {
  await db.query(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
    newId("event_log"), e.organisationId, e.personId, e.action, e.recordId, e.at, JSON.stringify(e.detail ?? {}),
  ]);
}

/**
 * The status the supplier had before its LATEST hold. Holds are ordered by their own counter (`detail.seq`, 1, 2, 3…
 * per supplier, written under the supplier's row lock), never by `at`: under the demo date the clock's time of day
 * can go back. Null when no hold row was written.
 */
export async function statusBeforeHold(db: Db, organisationId: string, supplierId: string): Promise<string | null> {
  const r = await db.query<{ status: string | null }>(
    `SELECT detail->>'statusBefore' AS status FROM event_log
      WHERE organisation_id = $1 AND record_id = $2 AND action = 'supplier.held' ORDER BY (detail->>'seq')::int DESC NULLS LAST LIMIT 1`,
    [organisationId, supplierId],
  );
  return r.rows[0]?.status ?? null;
}

/** The counter of the next hold of a supplier: one more than its latest. Call it under the supplier's row lock. */
export async function nextHoldSeq(db: Db, organisationId: string, supplierId: string): Promise<number> {
  const r = await db.query<{ n: number }>(
    `SELECT COALESCE(MAX((detail->>'seq')::int), 0) + 1 AS n FROM event_log WHERE organisation_id = $1 AND record_id = $2 AND action = 'supplier.held'`,
    [organisationId, supplierId],
  );
  return Number(r.rows[0]?.n ?? 1);
}

/** The state of the supplier's creation change (New supplier policy); null when it was created without one. */
export async function creationState(db: Db, organisationId: string, supplierId: string): Promise<string | null> {
  const r = await db.query<{ state: string }>(
    `SELECT state FROM supplier_change WHERE organisation_id = $1 AND supplier_id = $2 AND kind = 'create' ORDER BY (state = 'pending') DESC, id LIMIT 1`,
    [organisationId, supplierId],
  );
  return r.rows[0]?.state ?? null;
}
