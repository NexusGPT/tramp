/**
 * tramp's developer scopes: the one definition (docs/spec/developer-platform.md section 7.3, spine 18). A scope is
 * `<resource>:read` or `<resource>:write`; `write` includes `read`. A scope opens actions of RIGHTS; it never adds a
 * right the token's person or agent lacks (DEV-17: scope first, then the person's right, then the entities).
 */
const RESOURCES_READ_WRITE = [
  "accounting", "ai_cost", "approval_policies", "approvals", "attendees", "cash_accounts", "custom_records",
  "departments", "documents", "expenses", "item_receipts", "locations", "mailbox_opt_outs", "movements",
  "organisation", "pay_backs", "payment_orders", "people", "purchase_orders", "purchase_requests", "spend_limits",
  "spend_programs", "suppliers", "bills", "webhooks", "contracts", "receivables",
] as const;
const READ_ONLY_RESOURCES = ["activity", "budgets", "entities", "forms", "tasks", "trips", "bank_statements"] as const;
const WRITE_ONLY_SCOPES = ["ai_usage:write", "comments:write"] as const;

export const SCOPES: readonly string[] = [
  ...RESOURCES_READ_WRITE.flatMap((r) => [`${r}:read`, `${r}:write`]),
  ...READ_ONLY_RESOURCES.map((r) => `${r}:read`),
  ...WRITE_ONLY_SCOPES,
].sort();
const SCOPE_SET = new Set(SCOPES);

/** "only an admin can approve an app that asks one" (section 7.3). */
export const ADMIN_ONLY_SCOPES: readonly string[] = ["webhooks:write", "custom_records:write", "people:write", "approval_policies:write", "accounting:write"];

export function isScope(value: string): boolean {
  return SCOPE_SET.has(value);
}

/** The scopes of a list that tramp does not know (for an `invalid` answer naming them). */
export function unknownScopes(values: readonly string[]): string[] {
  return values.filter((v) => !SCOPE_SET.has(v));
}

/** True when the granted scopes cover `needed`: the same scope, or the write scope of the same resource. */
export function scopeAllows(granted: readonly string[], needed: string): boolean {
  if (granted.includes(needed)) return true;
  const [resource, level] = needed.split(":");
  return level === "read" && granted.includes(`${resource}:write`);
}

/** A read-only connection (DEV-29) keeps only the `:read` scopes of what it asked. */
export function readOnlyScopes(scopes: readonly string[]): string[] {
  return scopes.filter((s) => s.endsWith(":read"));
}

/** The scopes of `asked` that the app may hand out: every asked scope must be one of the app's own. */
export function narrowScopes(appScopes: readonly string[], asked: readonly string[] | null): { scopes: string[]; outside: string[] } {
  if (asked === null) return { scopes: [...appScopes], outside: [] };
  return { scopes: asked.filter((s) => appScopes.includes(s)), outside: asked.filter((s) => !appScopes.includes(s)) };
}
