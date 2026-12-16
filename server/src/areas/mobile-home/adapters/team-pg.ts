import type { CoreDatabase } from "../../../core/index.js";

/** pay_back.state of 0003 that is money spent or on its way: never a draft, a rejection or a cancellation. */
const SPENT_PAY_BACK = "'pending', 'approved', 'in_batch', 'handed_to_bank_app', 'paid', 'paid_elsewhere', 'failed'";

/** One person who reports to the caller, with their spending of one month inside the caller's entities. */
export interface ReportSpending { personId: string; name: string; byCategory: Array<{ category: "card" | string; cents: number; currency: string }>; waitingCount: number }

/**
 * The people whose person.reports_to is the caller (0004), active, of the caller's organisation, and for each one
 * the month's card payments and pay-backs (by kind) INSIDE the caller's entities, summed per currency, plus the
 * items still waiting there (expenses to complete or submitted, pay-backs pending approval).
 */
export async function reportsSpending(db: CoreDatabase, q: { managerId: string; organisationId: string; entityIds: readonly string[]; month: string }): Promise<ReportSpending[]> {
  const people = (await db.pool.query<{ id: string; name: string }>(
    `SELECT id, name FROM person WHERE organisation_id = $1 AND reports_to = $2 AND status = 'active' ORDER BY name, id`, [q.organisationId, q.managerId])).rows;
  if (people.length === 0) return [];
  const ids = people.map((p) => p.id);
  const sums = (await db.pool.query<{ person_id: string; category: string; cents: string; currency: string }>(
    `SELECT x.spender_person_id AS person_id, 'card' AS category, sum(m.amount_cents)::bigint AS cents, m.amount_currency AS currency
       FROM expense x JOIN movement m ON m.id = x.movement_id
      WHERE x.spender_person_id = ANY($1) AND m.entity_id = ANY($2) AND to_char(m.date, 'YYYY-MM') = $3 GROUP BY 1, 2, 4
     UNION ALL
     SELECT p.payee_person_id, p.kind, sum(p.amount_cents)::bigint, p.amount_currency
       FROM pay_back p WHERE p.payee_person_id = ANY($1) AND p.organisation_id = $4 AND p.entity_id = ANY($2) AND to_char(p.purchase_date, 'YYYY-MM') = $3
        AND p.state IN (${SPENT_PAY_BACK}) GROUP BY 1, 2, 4`,
    [ids, [...q.entityIds], q.month, q.organisationId])).rows;
  const waiting = (await db.pool.query<{ person_id: string; n: string }>(
    `SELECT person_id, count(*) AS n FROM (
       SELECT x.spender_person_id AS person_id FROM expense x JOIN movement m ON m.id = x.movement_id WHERE x.spender_person_id = ANY($1) AND m.entity_id = ANY($2) AND x.state IN ('to_complete', 'submitted')
       UNION ALL SELECT p.payee_person_id FROM pay_back p WHERE p.payee_person_id = ANY($1) AND p.organisation_id = $3 AND p.entity_id = ANY($2) AND p.state = 'pending') w GROUP BY person_id`,
    [ids, [...q.entityIds], q.organisationId])).rows;
  return people.map((p) => ({
    personId: p.id, name: p.name,
    byCategory: sums.filter((s) => s.person_id === p.id).map((s) => ({ category: s.category, cents: Number(s.cents), currency: s.currency })),
    waitingCount: Number(waiting.find((w) => w.person_id === p.id)?.n ?? 0),
  }));
}

/** A spending limit's purpose when the caller may read it: its entity in scope, and its owner or a finance lead. */
export async function spendLimitLabel(db: CoreDatabase, q: { id: string; organisationId: string; entityIds: readonly string[]; personId: string; financeLead: boolean }): Promise<string | null> {
  const r = await db.pool.query<{ purpose: string }>(
    `SELECT purpose FROM spend_limit WHERE id = $1 AND organisation_id = $2 AND entity_id = ANY($3) AND (owner_id = $4 OR $5)`,
    [q.id, q.organisationId, [...q.entityIds], q.personId, q.financeLead]);
  return r.rows[0]?.purpose ?? null;
}
