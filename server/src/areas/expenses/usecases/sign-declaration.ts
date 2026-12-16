import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { declarationPdf } from "../declaration-pdf.js";
import { recordId } from "../ids.js";
import { loadExpense } from "../load.js";
import { euroOfPayment, moneyText, paymentOf } from "../money.js";
import { pairDocument, storeDocument } from "../receipts.js";
import { publishedFor, requirementsOf, setRequirement } from "../requirements.js";
import { declarationLimitOf } from "../rules.js";

export const DeclarationBody = z
  .object({ what: z.string().min(1).max(200), purpose: z.string().min(1).max(500), whyMissing: z.string().min(1).max(500), signedName: z.string().min(1).max(200) })
  .strict();

/**
 * POST /v1/expenses/{expenseId}/declaration (EXP-29): the spender signs a missing-receipt declaration for a booked
 * payment up to EXP_DECLARATION_MAX; above it, `not_allowed` with the limit shown. The signed PDF becomes the
 * expense's document (source `declaration`, which can never be deleted: EXP-H10).
 */
export async function signDeclaration(ctx: UseCaseContext, expenseId: string, body: z.infer<typeof DeclarationBody>): Promise<unknown> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const x = await loadExpense(db.pool, session, expenseId);
  if (x.spenderPersonId !== session.personId) throw new ApiFailure("not_allowed", "only the person who paid signs a declaration");
  // expenses.md:251: the person types their own name; another name is not a signature
  const me = (await db.pool.query<{ name: string }>(`SELECT name FROM person WHERE id = $1 AND organisation_id = $2`, [session.personId, session.organisationId])).rows[0];
  const same = (a: string) => a.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  if (me === undefined || same(me.name) !== same(body.signedName)) {
    throw new ApiFailure("invalid", "the signed name is not yours: type your own name", { fields: [{ path: "body.signedName", problem: "name differs" }] });
  }
  // the limit is in euros: a payment in another currency is judged by its euro value, marked converted; with no rate, refused
  const limit = declarationLimitOf((await publishedFor(db.pool, x))?.rules ?? null);
  const euro = await euroOfPayment(x);
  const shown = `${moneyText(paymentOf(x))}${euro?.converted ? ` (${moneyText({ cents: euro.cents, currency: "EUR" })} converted at the ECB rate of ${euro.rateDate})` : ""}`;
  if (euro === null) throw new ApiFailure("not_allowed", `a declaration covers at most ${moneyText({ cents: limit, currency: "EUR" })}; this payment is ${shown} and no ECB rate is known to compare it`);
  if (euro.cents > limit) {
    throw new ApiFailure("not_allowed", `a declaration covers at most ${moneyText({ cents: limit, currency: "EUR" })}; this payment is ${shown}: add the receipt or say there is none`);
  }
  if ((await requirementsOf(db.pool, x)).some((r) => r.kind === "receipt" && r.state === "met")) throw new ApiFailure("conflict", "a receipt is already on this expense");
  const now = ctx.ports.clock.now();
  const bytes = declarationPdf([
    "Missing-receipt declaration", `Payment: ${x.counterparty}, ${moneyText(paymentOf(x))}, ${x.date}`, `What: ${body.what}`,
    `Purpose: ${body.purpose}`, `Why the receipt is missing: ${body.whyMissing}`, `Signed: ${body.signedName}, ${now}`,
  ]);
  return withTransaction(db, async (c) => {
    await loadExpense(c, session, expenseId, true);
    const already = await c.query(`SELECT 1 FROM declaration WHERE expense_id = $1 AND organisation_id = $2`, [x.id, x.organisationId]);
    if (already.rows.length > 0) throw new ApiFailure("conflict", "this expense already has its signed declaration");
    const documentId = await storeDocument(c, ctx.ports, { entityId: x.entityId, file: { fileName: "declaration.pdf", contentType: "application/pdf" }, bytes, source: "declaration", read: null, createdBy: session.personId });
    await pairDocument(c, x, documentId, session.personId, now);
    const id = recordId("declaration");
    await c.query(
      `INSERT INTO declaration (id, organisation_id, entity_id, expense_id, what, purpose, why_missing, signed_name, signed_at, document_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, x.organisationId, x.entityId, x.id, body.what, body.purpose, body.whyMissing, body.signedName, now, documentId],
    );
    await setRequirement(c, x, "receipt", "declared", session.personId);
    return { id, declaration: { id, expenseId: x.id, ...body, signedAt: now, documentId }, document: { id: documentId, fileName: "declaration.pdf", source: "declaration" } };
  });
}
