import { ctxOf } from "../../../core/index.js";
import type { RouteHandler } from "../../../ports/index.js";
import { bodyOf, paramOf, queryOf } from "../input.js";
import { PolicyQuery, getExpensePolicy } from "../usecases/get-expense-policy.js";
import { PublishBody, publishExpensePolicy } from "../usecases/publish-expense-policy.js";
import { DraftBody, saveExpensePolicyDraft } from "../usecases/save-expense-policy-draft.js";
import { TestBody, testExpensePolicy } from "../usecases/test-expense-policy.js";

/** The expense policy of an entity: versions, draft, publish, test (EXP-21, 43, 45). {entityId} is the core's scope. */
export const policyHandlers: Record<string, RouteHandler> = {
  "GET /v1/entities/{entityId}/expense-policy": async (q) => getExpensePolicy(ctxOf(q), paramOf(q, "entityId"), queryOf(q, PolicyQuery)),
  "PUT /v1/entities/{entityId}/expense-policy/draft": async (q) => saveExpensePolicyDraft(ctxOf(q), paramOf(q, "entityId"), bodyOf(q, DraftBody)),
  "POST /v1/entities/{entityId}/expense-policy/publish": async (q) => publishExpensePolicy(ctxOf(q), paramOf(q, "entityId"), bodyOf(q, PublishBody)),
  "POST /v1/entities/{entityId}/expense-policy/test": async (q) => testExpensePolicy(ctxOf(q), paramOf(q, "entityId"), bodyOf(q, TestBody)),
};
