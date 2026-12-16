/**
 * The developer scope of each /dev/v1 route of the expenses part (expenses.md EXP-51, "with the keys and scopes of
 * developer-platform.md"), read where the route table carries no scope: developer-platform.md 7.3 maps Ramp's memos
 * to expenses:*, its receipts to documents:* and its receipt integrations to mailbox_opt_outs:*. A route mark in the
 * contract wins; this list goes once the table carries the marks (rule 6.7).
 */
export const DEV_ROUTE_SCOPES: Readonly<Record<string, string>> = {
  listDevExpenses: "expenses:read",
  getDevExpense: "expenses:read",
  getMemo: "expenses:read",
  postMemo: "expenses:write",
  listReceipts: "documents:read",
  createReceipt: "documents:write",
  listReceiptOptOuts: "mailbox_opt_outs:read",
  createReceiptOptOut: "mailbox_opt_outs:write",
  deleteReceiptOptOuts: "mailbox_opt_outs:write",
};

/** The scope a token needs for a version 2 route: the table's mark, else this list, else null (the owning part decides). */
export function devScopeOf(route: { operationId: string; scope: string | null } | undefined): string | null {
  if (route === undefined) return null;
  return route.scope ?? DEV_ROUTE_SCOPES[route.operationId] ?? null;
}
