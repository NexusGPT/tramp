import type { RouteHandler, RouteRegistrar } from "../ports/index.js";
import { registerExpenseApprovalSubject } from "../areas/expenses/approval-subject.js";
import { registerExpensesPort } from "../areas/expenses/port.js";
import { developerHandlers } from "../areas/expenses/routes/developer.js";
import { expenseHandlers } from "../areas/expenses/routes/expenses.js";
import { peopleHandlers } from "../areas/expenses/routes/people.js";
import { policyHandlers } from "../areas/expenses/routes/policy.js";
import { receiptHandlers } from "../areas/expenses/routes/receipts.js";
import { registerExpenseScopes } from "../areas/expenses/scope.js";

/**
 * Lane svc-expenses: the 55 requests of docs/spec/expenses.md section 6 (contracts/src/v2/route-table.ts, file
 * v2-expenses), each key written here in full (server/tests/contract.spec.ts reads them in this file). Thin: the core
 * has checked the session, the scope of every path id (areas/expenses/scope.ts for {expenseId}, {cardId}, {commentId},
 * {memoRuleId}, {policyCheckId}, each by its id prefix) and the route's right; each use case checks its inputs and
 * the per-record rules. It also registers the `expenses` area port (match, detach) and the `expense` approval subject.
 */
const KEYS = [
  "GET /dev/v1/expenses", "GET /dev/v1/expenses/{id}", "GET /dev/v1/memos/{expenseId}", "POST /dev/v1/memos/{expenseId}",
  "DELETE /dev/v1/receipt-opt-outs", "GET /dev/v1/receipt-opt-outs", "POST /dev/v1/receipt-opt-outs", "GET /dev/v1/receipts", "POST /dev/v1/receipts",
  "GET /v1/attendees", "POST /v1/attendees", "POST /v1/attendees/import",
  "GET /v1/cards", "PATCH /v1/cards/{cardId}",
  "GET /v1/comments", "POST /v1/comments", "PUT /v1/comments/subscription", "DELETE /v1/comments/{commentId}", "PATCH /v1/comments/{commentId}",
  "GET /v1/entities/{entityId}/expense-policy", "PUT /v1/entities/{entityId}/expense-policy/draft",
  "POST /v1/entities/{entityId}/expense-policy/publish", "POST /v1/entities/{entityId}/expense-policy/test",
  "GET /v1/expenses", "PATCH /v1/expenses", "POST /v1/expenses/approve", "GET /v1/expenses/missing", "POST /v1/expenses/missing/upload",
  "POST /v1/expenses/receipts/zip", "POST /v1/expenses/remind", "POST /v1/expenses/submit",
  "GET /v1/expenses/{expenseId}", "PATCH /v1/expenses/{expenseId}", "POST /v1/expenses/{expenseId}/approve",
  "POST /v1/expenses/{expenseId}/declaration", "POST /v1/expenses/{expenseId}/dismiss", "PUT /v1/expenses/{expenseId}/no-receipt",
  "POST /v1/expenses/{expenseId}/not-recognised", "POST /v1/expenses/{expenseId}/policy-wrong", "POST /v1/expenses/{expenseId}/receipts",
  "DELETE /v1/expenses/{expenseId}/receipts/{documentId}", "POST /v1/expenses/{expenseId}/reject", "POST /v1/expenses/{expenseId}/structured-file",
  "GET /v1/handbook", "PUT /v1/handbook", "POST /v1/handbook/ack", "POST /v1/handbook/publish",
  "GET /v1/mailbox-opt-outs", "POST /v1/mailbox-opt-outs", "DELETE /v1/mailbox-opt-outs/{id}",
  "PUT /v1/me/reminder-pause", "DELETE /v1/memo-rules/{memoRuleId}", "GET /v1/memo-suggestions",
  "POST /v1/policy-checks/{policyCheckId}/overrule", "GET /v1/read-failures",
] as const;

const HANDLERS: Record<string, RouteHandler> = { ...expenseHandlers, ...receiptHandlers, ...policyHandlers, ...peopleHandlers, ...developerHandlers };

export default function routes(r: RouteRegistrar): void {
  registerExpenseScopes();
  registerExpenseApprovalSubject();
  registerExpensesPort(r.db ?? null);
  for (const key of KEYS) {
    const handler = HANDLERS[key];
    if (handler === undefined) throw new Error(`v2-expenses: no handler for ${key}`);
    r.serve(key, handler);
  }
  const extra = Object.keys(HANDLERS).filter((k) => !(KEYS as readonly string[]).includes(k));
  if (extra.length > 0) throw new Error(`v2-expenses: handlers with no key in this file: ${extra.join(", ")}`);
}
