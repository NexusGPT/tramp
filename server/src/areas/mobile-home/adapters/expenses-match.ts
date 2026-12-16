import { areaPort, type Session } from "../../../ports/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import type { MatchCapture } from "../ports.js";

/**
 * The expenses.match area port (expenses.md EXP-02), seen through this area's MatchCapture. Asking for it throws
 * 501 not_built naming the port while svc-expenses has not registered it, BEFORE the caller writes anything.
 * The matched expense is described from its movement; its entity is read without the caller's scope only so that
 * the use case can refuse a match outside it (the answer then never carries these facts).
 */
export function expensesMatch(db: CoreDatabase, session: Session): MatchCapture {
  const port = areaPort("expenses");
  return {
    execute: async (q) => {
      const found = await port.match({ session, captureId: q.captureId, documentId: q.documentId, amount: q.amount, date: q.date, merchant: q.merchant });
      if (found === null) return null;
      const r = await db.pool.query<{ entity_id: string; supplier: string; cents: string; day: string }>(
        `SELECT m.entity_id, m.counterparty AS supplier, m.amount_cents AS cents, to_char(m.date, 'YYYY-MM-DD') AS day
           FROM expense x JOIN movement m ON m.id = x.movement_id WHERE x.id = $1 AND x.organisation_id = $2`,
        [found.expenseId, session.organisationId],
      );
      const row = r.rows[0];
      if (row === undefined) return null;
      return { subjectType: "expense", subjectId: found.expenseId, entityId: row.entity_id, supplier: row.supplier, amountCents: Number(row.cents), date: row.day };
    },
  };
}
