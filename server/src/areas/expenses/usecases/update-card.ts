import { z } from "zod";
import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { idOf } from "../input.js";
import { listCards } from "./list-cards.js";

export const CardBody = z.object({ holderPersonId: idOf("per").nullable().optional(), spendLimitId: idOf("lim").nullable().optional() }).strict();

/**
 * PATCH /v1/cards/{cardId} (EXP-01, EXP-H6): the admin links a card to its holder. The new holder spends from now
 * on: expenses already made stay their spender's (a holder change never moves an expense). A card's spend limit is
 * budgets.md's (spend_limit.bank_card_ids): only `null` is taken here until svc-budgets offers the link.
 */
export async function updateCard(ctx: UseCaseContext, cardId: string, body: z.infer<typeof CardBody>): Promise<unknown> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  if (body.spendLimitId) throw new ApiFailure("not_built", "a card's spend limit is set in budgets.md (svc-budgets: spend_limit.bank_card_ids)");
  if (body.holderPersonId) {
    const p = await db.query(`SELECT 1 FROM person WHERE id = $1 AND organisation_id = $2 AND status <> 'removed'`, [body.holderPersonId, session.organisationId]);
    if (p.rows.length === 0) throw notFound();
  }
  if (body.holderPersonId !== undefined) {
    const r = await db.query(`UPDATE bank_card SET holder_person_id = $3 WHERE id = $1 AND organisation_id = $2 AND entity_id = ANY($4::text[])`, [cardId, session.organisationId, body.holderPersonId, session.entityIds]);
    if ((r.rowCount ?? 0) === 0) throw notFound();
  }
  const card = (await listCards(ctx, {})).items.find((c) => (c as { id: string }).id === cardId);
  if (card === undefined) throw notFound();
  return card;
}
