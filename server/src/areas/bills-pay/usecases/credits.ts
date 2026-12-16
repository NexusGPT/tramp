import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { CreditRow } from "../adapters/postgres.js";
import { amountToPayOf, billsForPay, creditById, insertCredit, listCredits as readCredits, liveOrdersOf, useCredit } from "../adapters/postgres.js";
import { cents } from "../domain.js";

/** GET /v1/supplier-credits: the organisation's supplier credit notes, filtered by supplier and state. */
export async function listCredits(ctx: UseCaseContext, q: { supplierId?: string; state?: string }): Promise<{ credits: CreditRow[] }> {
  return { credits: await readCredits(dbOf(ctx).pool, sessionOf(ctx), q) };
}

/** POST /v1/supplier-credits (BILL-55): a credit note typed by hand, open with all of its amount left. */
export async function addCredit(ctx: UseCaseContext, body: { supplierId: string; number: string; amount: { cents: number; currency: string }; issuedOn?: string; documentId?: string }): Promise<{ id: string; credit: CreditRow }> {
  if (body.amount.cents <= 0) throw new ApiFailure("invalid", "a credit note of zero is not kept", { fields: [{ path: "body/amount/cents", problem: "zero" }] });
  const credit = await insertCredit(dbOf(ctx).pool, sessionOf(ctx), { supplierId: body.supplierId, number: body.number, amount: body.amount, issuedOn: body.issuedOn ?? null, documentId: body.documentId ?? null });
  return { id: credit.id, credit };
}

/**
 * POST /v1/supplier-credits/{creditId}/apply (BILL-55): part of a credit lowers one bill of the same supplier. Never
 * above the credit left, never above what is left unpaid on the bill once its live orders count (`invalid`). The credit
 * row then the bill row are locked, in that order, so two applications of one credit run one after the other.
 */
export async function applyCredit(ctx: UseCaseContext, creditId: string, body: { billId: string; amount: { cents: number; currency: string } }): Promise<{ id: string; credit: CreditRow; creditUseId: string }> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (c) => {
    const credit = await creditById(c, session, creditId, true);
    if (credit === null) throw notFound();
    const [bill] = await billsForPay(c, session, [body.billId], { lock: true });
    if (bill === undefined) throw notFound();
    const invalid = (path: string, problem: string, message: string) => new ApiFailure("invalid", message, { fields: [{ path, problem }] });
    if (credit.state !== "open") throw invalid("path/creditId", credit.state, `credit ${credit.number} is ${credit.state}`);
    if (credit.supplierId !== bill.supplierId) throw invalid("body/billId", "another supplier", `credit ${credit.number} is from another supplier than bill ${bill.number}`);
    if (body.amount.currency !== credit.amount.currency || body.amount.currency !== bill.currency) throw invalid("body/amount/currency", "another currency", "the credit, the bill and the amount must share one currency");
    if (body.amount.cents <= 0) throw invalid("body/amount/cents", "zero", "apply an amount above zero");
    if (body.amount.cents > credit.amountLeft.cents) throw invalid("body/amount/cents", "above the credit left", `only ${cents(credit.amountLeft.cents)} is left on credit ${credit.number}`);
    const unpaid = (await amountToPayOf(c, bill)) - (await liveOrdersOf(c, bill.id));
    if (body.amount.cents > unpaid) throw invalid("body/amount/cents", "above the bill's unpaid amount", `only ${cents(Math.max(unpaid, 0))} is left unpaid on bill ${bill.number}`);
    const used = await useCredit(c, session, credit, bill.id, body.amount.cents);
    return { id: credit.id, credit: used.credit, creditUseId: used.useId };
  });
}
