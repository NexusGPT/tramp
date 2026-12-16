import { z } from "zod";
import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { Session, UseCaseContext } from "../../../ports/index.js";
import { visibleArgs, visibleSql } from "../db.js";
import type { Db } from "../db.js";
import { QueryBool, idOf } from "../input.js";
import { FACTS_SELECT } from "../load.js";
import type { ExpenseFacts } from "../load.js";
import { missingOf, requirementsOf } from "../requirements.js";
import { expenseRecord, movementOf } from "../view.js";

const PAGE = 50;
export const ListQuery = z
  .object({
    mine: QueryBool.optional(),
    state: z.enum(["to_complete", "submitted", "approved", "changes_requested", "repayment_requested", "rejected", "closed"]).optional(),
    tab: z.enum(["to_review", "all", "missing", "flagged"]).optional(),
    entityId: idOf("ent").optional(),
    cardId: idOf("bc").optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    missing: QueryBool.optional(),
    cursor: idOf("exp").optional(),
  })
  .strict();

/**
 * The expenses the list's filters name, within the caller's reach, newest payment first: at most `limit` rows. A filter
 * naming a card out of reach answers not_found (an entity out of reach is refused by the core's input scope).
 */
export async function listedExpenses(db: Db, session: Session, q: z.infer<typeof ListQuery>, limit: number): Promise<ExpenseFacts[]> {
  if (q.cardId !== undefined) {
    const card = await db.query(`SELECT 1 FROM bank_card WHERE id = $1 AND organisation_id = $2 AND entity_id = ANY($3::text[])`, [q.cardId, session.organisationId, session.entityIds]);
    if (card.rows.length === 0) throw notFound();
  }
  const state = q.state ?? (q.tab === "to_review" ? "submitted" : null);
  const r = await db.query<ExpenseFacts>(
    `${FACTS_SELECT} WHERE ${visibleSql({ org: 1, entities: 2, me: 3, all: 4 })}
       AND ($5::boolean IS NOT TRUE OR e.spender_person_id = $3) AND ($6::text IS NULL OR e.state = $6)
       AND ($7::text IS NULL OR m.entity_id = $7) AND ($8::text IS NULL OR e.bank_card_id = $8)
       AND ($9::date IS NULL OR m.date >= $9) AND ($10::date IS NULL OR m.date <= $10)
       AND ($11::text IS NULL OR (m.date, e.id) < (SELECT m2.date, e2.id FROM expense e2 JOIN movement m2 ON m2.id = e2.movement_id WHERE e2.id = $11))
       AND ($12::boolean IS NOT TRUE OR e.verdict IN ('needs_review', 'out_of_policy'))
     ORDER BY m.date DESC, e.id DESC LIMIT ${limit}`,
    [...visibleArgs(session), q.mine ?? null, state, q.entityId ?? null, q.cardId ?? null, q.from ?? null, q.to ?? null, q.cursor ?? null, q.tab === "flagged"],
  );
  return r.rows;
}

/**
 * GET /v1/expenses (W1, W5): the expenses the caller may read, newest payment first, with what each still misses.
 * A member reads only their own (the card's holder at the time of each payment is its spender: EXP-H6), a finance
 * lead or an accountant every expense of their entities. `mine` keeps the caller's own; `tab=to_review` the submitted.
 */
export async function listExpenses(ctx: UseCaseContext, q: z.infer<typeof ListQuery>): Promise<{ items: unknown[]; nextCursor: string | null }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const rows = await listedExpenses(db, session, q, PAGE + 1);
  const page = rows.slice(0, PAGE);
  const items: unknown[] = [];
  for (const x of page) {
    const missing = missingOf(await requirementsOf(db, x));
    if ((q.missing === true || q.tab === "missing") && missing.length === 0) continue;
    items.push({ ...expenseRecord(x), movement: await movementOf(x), missing });
  }
  return { items, nextCursor: rows.length > PAGE ? (page[page.length - 1]?.id ?? null) : null };
}
