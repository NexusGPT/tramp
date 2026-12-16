import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { V2Failure } from "../../../ports/v2/index.js";
import { aiFor, paymentPrompt } from "../ai.js";
import { loadExpense } from "../load.js";
import { publishedFor } from "../requirements.js";

export const PolicyWrongBody = z.object({ note: z.string().min(1).max(1000) }).strict();

/**
 * POST /v1/expenses/{expenseId}/policy-wrong (EXP-47): the reviewer says the policy is wrong; the AI proposes an edit,
 * which waits for the admin (ai-agents.md: apply or skip). Nothing here changes a policy version: only a published
 * draft does. No AI key: `needs_ai_key`, and nothing is sent.
 */
export async function reportPolicyWrong(ctx: UseCaseContext, expenseId: string, body: z.infer<typeof PolicyWrongBody>): Promise<{ proposal: unknown }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const x = await loadExpense(db, session, expenseId);
  const ai = await aiFor(db, x.organisationId);
  if (ai === null) throw new V2Failure("needs_ai_key", "proposing a policy edit needs an AI key (Settings, AI)");
  const policy = await publishedFor(db, x);
  const passages = (policy?.passages ?? []).filter((p) => p.audience === "employees").map((p) => ({ number: p.number, text: p.text }));
  const proposal = await ai.propose({
    session, organisationId: x.organisationId, subjectType: "expense", subjectId: x.id, kind: "policy_edit",
    prompt: { payment: paymentPrompt(x), verdict: x.verdict, note: body.note, policyVersion: policy?.number ?? null, passages },
  });
  return { proposal };
}
