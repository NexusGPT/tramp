/**
 * The scope each route of THIS part needs from a developer token (developer-platform.md sections 6.3 to 6.5), read when
 * the route table carries no `scope` mark for it. A route of this part absent here is closed to tokens (session only).
 * Handed back: the contract's route table should carry these marks (rule 6.7); then this map goes.
 */
export const AREA_ROUTE_SCOPES: Readonly<Record<string, string>> = {
  listWebhooks: "webhooks:read",
  getWebhook: "webhooks:read",
  createWebhook: "webhooks:write",
  deleteWebhook: "webhooks:write",
  verifyWebhook: "webhooks:write",
  mockWebhookEvent: "webhooks:write",
  postAiUsage: "ai_usage:write",
  getTask: "tasks:read",
  listCustomTables: "custom_records:read",
  listCustomRows: "custom_records:read",
  createCustomTable: "custom_records:write",
  renameCustomTable: "custom_records:write",
  addCustomColumn: "custom_records:write",
  renameCustomColumn: "custom_records:write",
  setCustomRows: "custom_records:write",
  appendCustomCells: "custom_records:write",
  removeCustomCells: "custom_records:write",
  changeRowKey: "custom_records:write",
  deleteCustomRows: "custom_records:write",
};

/** The scope a call needs: the route table's mark first, then this part's own routes, else null (closed to tokens). */
export function scopeOfCall(call: { operationId: string | null; scope: string | null }): string | null {
  return call.scope ?? (call.operationId === null ? null : (AREA_ROUTE_SCOPES[call.operationId] ?? null));
}
