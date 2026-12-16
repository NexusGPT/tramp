import type { CoreDatabase } from "../../../core/index.js";

/** One card payment whose expense still needs its spender (APP-11). */
export interface CardPrompt { organisationId: string; entityId: string; movementId: string; expenseId: string; spenderPersonId: string; supplier: string; amountCents: number; currency: string; date: string }

/**
 * Card payments of the bank feed (outgoing movements with an expense) whose expense waits on its spender
 * (`to_complete`), from the last `days` days of the service clock. Every organisation of the copy: the job is not
 * a person's call, and each row carries its own organisation and entity.
 */
export async function cardPromptsDue(db: CoreDatabase, q: { today: string; days: number }): Promise<CardPrompt[]> {
  const r = await db.pool.query<{ organisation_id: string; entity_id: string; movement_id: string; expense_id: string; spender: string; supplier: string; cents: string; currency: string; day: string }>(
    `SELECT x.organisation_id, m.entity_id, m.id AS movement_id, x.id AS expense_id, x.spender_person_id AS spender, m.counterparty AS supplier,
            m.amount_cents AS cents, m.amount_currency AS currency, to_char(m.date, 'YYYY-MM-DD') AS day
       FROM expense x JOIN movement m ON m.id = x.movement_id JOIN entity e ON e.id = m.entity_id AND e.organisation_id = x.organisation_id
      WHERE x.state = 'to_complete' AND m.direction = 'out' AND m.date > $1::date - $2::int
      ORDER BY m.date, m.id`,
    [q.today, q.days],
  );
  return r.rows.map((x) => ({ organisationId: x.organisation_id, entityId: x.entity_id, movementId: x.movement_id, expenseId: x.expense_id, spenderPersonId: x.spender, supplier: x.supplier, amountCents: Number(x.cents), currency: x.currency, date: x.day }));
}
