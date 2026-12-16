import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { loadExpense } from "../load.js";
import { sendNotice } from "../notices.js";

export const NotRecognisedBody = z.object({ note: z.string().max(500).nullable().default(null) }).strict();

/**
 * POST /v1/expenses/{expenseId}/not-recognised: the card holder does not recognise the payment. Every finance lead of
 * the organisation is alerted at once (a possible fraud: the card is the bank's to block, never tramp's).
 */
export async function markNotRecognised(ctx: UseCaseContext, expenseId: string, body: z.infer<typeof NotRecognisedBody>): Promise<{ id: string; alerted: number }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const x = await loadExpense(db, session, expenseId);
  if (x.spenderPersonId !== session.personId) throw new ApiFailure("not_allowed", "only the card's holder says a payment is not theirs");
  const leads = await db.query<{ id: string }>(`SELECT id FROM person WHERE organisation_id = $1 AND role = 'finance_lead' AND status = 'active' ORDER BY id`, [x.organisationId]);
  let alerted = 0;
  for (const lead of leads.rows) {
    const sent = await sendNotice(db, ctx.ports.clock.now(), {
      organisationId: x.organisationId, entityId: x.entityId, recipientPersonId: lead.id, kind: "expense_not_recognised",
      expenseId: x.id, movementId: x.movementId, facts: { notRecognised: true, note: body.note }, dedupeKey: `expense:${x.id}:not_recognised:${lead.id}`,
    });
    if (sent) alerted++;
  }
  return { id: x.id, alerted };
}
