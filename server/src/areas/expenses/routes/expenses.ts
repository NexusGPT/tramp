import { ctxOf } from "../../../core/index.js";
import type { RouteHandler } from "../../../ports/index.js";
import { bodyOf, paramOf, queryOf } from "../input.js";
import { ApproveBody, approveExpense } from "../usecases/approve-expense.js";
import { ApproveManyBody, approveExpenses } from "../usecases/approve-expenses.js";
import { BulkBody, bulkUpdateExpenses } from "../usecases/bulk-update-expenses.js";
import { NoReceiptBody, declareNoReceipt } from "../usecases/declare-no-receipt.js";
import { DismissBody, dismissRequirements } from "../usecases/dismiss-requirements.js";
import { exportReceipts } from "../usecases/export-receipts.js";
import { getExpense } from "../usecases/get-expense.js";
import { ListQuery, listExpenses } from "../usecases/list-expenses.js";
import { MissingQuery, listMissingItems } from "../usecases/list-missing-items.js";
import { NotRecognisedBody, markNotRecognised } from "../usecases/mark-not-recognised.js";
import { OverruleBody, overrulePolicyCheck } from "../usecases/overrule-policy-check.js";
import { RejectBody, rejectExpense } from "../usecases/reject-expense.js";
import { RemindBody, remindExpenses } from "../usecases/remind-expenses.js";
import { PolicyWrongBody, reportPolicyWrong } from "../usecases/report-policy-wrong.js";
import { SubmitBody, submitExpenses } from "../usecases/submit-expenses.js";
import { UpdateBody, updateExpense } from "../usecases/update-expense.js";

const E = "expenseId";

/** The expense itself and its review (expenses.md section 6). Thin: parse, call the use case. */
export const expenseHandlers: Record<string, RouteHandler> = {
  "GET /v1/expenses": async (q) => listExpenses(ctxOf(q), queryOf(q, ListQuery)),
  "PATCH /v1/expenses": async (q) => bulkUpdateExpenses(ctxOf(q), bodyOf(q, BulkBody)),
  "POST /v1/expenses/approve": async (q) => approveExpenses(ctxOf(q), bodyOf(q, ApproveManyBody)),
  "GET /v1/expenses/missing": async (q) => listMissingItems(ctxOf(q), queryOf(q, MissingQuery)),
  "POST /v1/expenses/receipts/zip": async (q) => exportReceipts(ctxOf(q), bodyOf(q, ListQuery)),
  "POST /v1/expenses/remind": async (q) => remindExpenses(ctxOf(q), bodyOf(q, RemindBody)),
  "POST /v1/expenses/submit": async (q) => submitExpenses(ctxOf(q), bodyOf(q, SubmitBody)),
  "GET /v1/expenses/{expenseId}": async (q) => getExpense(ctxOf(q), paramOf(q, E)),
  "PATCH /v1/expenses/{expenseId}": async (q) => updateExpense(ctxOf(q), paramOf(q, E), bodyOf(q, UpdateBody)),
  "POST /v1/expenses/{expenseId}/approve": async (q) => approveExpense(ctxOf(q), paramOf(q, E), bodyOf(q, ApproveBody)),
  "POST /v1/expenses/{expenseId}/dismiss": async (q) => dismissRequirements(ctxOf(q), paramOf(q, E), bodyOf(q, DismissBody)),
  "PUT /v1/expenses/{expenseId}/no-receipt": async (q) => declareNoReceipt(ctxOf(q), paramOf(q, E), bodyOf(q, NoReceiptBody)),
  "POST /v1/expenses/{expenseId}/not-recognised": async (q) => markNotRecognised(ctxOf(q), paramOf(q, E), bodyOf(q, NotRecognisedBody)),
  "POST /v1/expenses/{expenseId}/policy-wrong": async (q) => reportPolicyWrong(ctxOf(q), paramOf(q, E), bodyOf(q, PolicyWrongBody)),
  "POST /v1/expenses/{expenseId}/reject": async (q) => rejectExpense(ctxOf(q), paramOf(q, E), bodyOf(q, RejectBody)),
  "POST /v1/policy-checks/{policyCheckId}/overrule": async (q) => overrulePolicyCheck(ctxOf(q), paramOf(q, "policyCheckId"), bodyOf(q, OverruleBody)),
};
