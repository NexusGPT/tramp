import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { findingsOf, worst } from "../checks.js";
import { MoneyIn, idOf } from "../input.js";
import { loadExpense } from "../load.js";
import { euroOfPayment } from "../money.js";
import { loadVersion } from "../policy-store.js";
import { requiredKinds } from "../rules.js";
import type { PaymentFacts } from "../rules.js";

export const TestBody = z
  .object({ expenseId: idOf("exp").optional(), sample: z.object({ amount: MoneyIn, counterparty: z.string().min(1).max(200), last4: z.string().regex(/^\d{4}$/).nullable().default(null) }).strict().optional() })
  .strict()
  .refine((b) => (b.expenseId === undefined) !== (b.sample === undefined), { message: "send expenseId or sample, one of them" });

/** POST /v1/entities/{entityId}/expense-policy/test: what the draft (else the published version) would ask and say. Stores nothing. */
export async function testExpensePolicy(ctx: UseCaseContext, entityId: string, body: z.infer<typeof TestBody>): Promise<unknown> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const version = (await loadVersion(db, session.organisationId, entityId, "draft")) ?? (await loadVersion(db, session.organisationId, entityId, "published"));
  let facts: PaymentFacts | null = body.sample ? { amountCents: body.sample.amount.cents, counterparty: body.sample.counterparty, last4: body.sample.last4 } : null;
  if (body.expenseId !== undefined) {
    const x = await loadExpense(db, session, body.expenseId);
    if (x.entityId !== entityId) throw new ApiFailure("invalid", "this expense is of another entity", { fields: [{ path: "body.expenseId", problem: "another entity" }] });
    const card = x.bankCardId === null ? null : (await db.query<{ last4: string }>(`SELECT last4 FROM bank_card WHERE id = $1`, [x.bankCardId])).rows[0]?.last4 ?? null;
    facts = { amountCents: (await euroOfPayment(x))?.cents ?? null, counterparty: x.counterparty, last4: card };
  }
  if (facts === null) throw new ApiFailure("invalid", "nothing to test");
  const findings = findingsOf(version, facts);
  return { versionNumber: version?.number ?? null, requirements: requiredKinds(version?.rules ?? null, facts), findings, verdict: worst(findings.map((f) => f.verdict)) };
}
