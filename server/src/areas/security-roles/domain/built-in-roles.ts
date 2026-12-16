import { RIGHTS } from "@tramp/contracts";
import { AI_ACCESS_ACTIONS, ALL_ACTIONS, actionsOfArea, isReadAction } from "./actions.js";

/** The keys of security-roles.md section 5 `role.built_in` (R4). */
export const BUILT_IN_KEYS = [
  "owner", "admin", "employee", "member", "finance_lead", "accountant", "bookkeeper", "it_admin",
  "view_only_admin", "accounts_payable", "accounts_receivable", "manager", "assistant", "guest",
] as const;
export type BuiltInKey = (typeof BUILT_IN_KEYS)[number];

export interface BuiltInRole {
  key: BuiltInKey;
  name: string;
  kind: "base" | "add_on";
  /** R5: the bases an add-on may go on (null for a base role). */
  basesAllowed: BuiltInKey[] | null;
  actions: string[];
  /** R6: `read` is fixed for every role; owner and admin cannot be edited at all. */
  fixedActions: string[];
  scopable: boolean;
  editable: boolean;
}

/** SEC-30: only the owner hands ownership over; admins may ask and confirm a closure (SEC-50). */
const OWNER_ONLY = ["transfer_ownership"];
/**
 * accounting-sync.md section 6: `manage_accounting` is the admin's and the finance lead's; `sync_accounting` is the
 * finance lead's and the built-in bookkeeper's, never the admin's.
 */
export const NOT_FOR_ADMIN: readonly string[] = [...OWNER_ONLY, "sync_accounting"];
const NOT_FOR_BOOKKEEPER = ["manage_accounting"];
const memberV1 = Object.entries(RIGHTS.member).filter(([, ok]) => ok).map(([a]) => a);
const SELF_SERVICE = ["read", "submit_expense", "submit_pay_back", "manage_own_payee", "request_repayment", "edit_trip", "request_purchase", "comment", "capture"];
const reads = ALL_ACTIONS.filter(isReadAction);
/** 5.12: admin and finance lead hold both AI access actions; accountant, member and employee connect; nobody else. */
const CONNECT_AI = ["connect_ai_tool"];
const NO_AI_ACCESS = (actions: string[]): string[] => actions.filter((a) => !(AI_ACCESS_ACTIONS as readonly string[]).includes(a));
const IT_ADMIN = NO_AI_ACCESS(["read", "read_people", "manage_security", "manage_provisioning", "manage_connection", "answer_sign_in", ...actionsOfArea("developer-platform")]);
const AP = ["read", "add_bill", "correct_bill", "approve_bill", "pay_bill"];
const AR = ["read", "read_invoice", "edit_invoice", "send_invoice", "apply_payment", "credit_invoice", "manage_customers"];
const BOOKKEEPER = NO_AI_ACCESS([...reads, "read_coding", "edit_coding", "mark_ready", ...actionsOfArea("accounting-sync")]).filter((x) => !NOT_FOR_BOOKKEEPER.includes(x));
/** svc-reports' member rule (its reports policy, docs/spec/dashboards.md section 7): a member and an accountant read, make and export reports. */
const REPORTS = ["read_reports", "manage_reports", "export_table"];
/** svc-intake's rule (its policy intake.use_extension): every person may use the browser extension. */
const EVERYONE = ["read", "use_extension"];

function role(key: BuiltInKey, name: string, kind: "base" | "add_on", actions: string[], extra: Partial<BuiltInRole> = {}): BuiltInRole {
  const known = [...new Set([...EVERYONE, ...actions])].filter((a) => ALL_ACTIONS.includes(a)).sort();
  return { key, name, kind, basesAllowed: null, actions: known, fixedActions: ["read"], scopable: false, editable: true, ...extra };
}

/** R4, the built-in roles, each a set of actions of the contract. R5 sits in `basesAllowed`. */
export const BUILT_IN_ROLES: readonly BuiltInRole[] = [
  role("owner", "Owner", "base", [...ALL_ACTIONS], { editable: false, fixedActions: [...ALL_ACTIONS] }),
  role("admin", "Admin", "base", ALL_ACTIONS.filter((a) => !NOT_FOR_ADMIN.includes(a)), { editable: false, fixedActions: ALL_ACTIONS.filter((a) => !NOT_FOR_ADMIN.includes(a)) }),
  role("finance_lead", "Finance lead", "base", ALL_ACTIONS.filter((a) => !OWNER_ONLY.includes(a) && !["manage_roles", "manage_security"].includes(a))),
  role("member", "Member", "base", [...memberV1, ...SELF_SERVICE, ...REPORTS, ...CONNECT_AI, "code"]),
  role("employee", "Employee", "base", [...SELF_SERVICE, ...CONNECT_AI]),
  role("accountant", "Accountant", "base", [...reads, ...REPORTS, ...CONNECT_AI]),
  role("bookkeeper", "Bookkeeper", "add_on", BOOKKEEPER, { basesAllowed: ["employee", "accountant", "it_admin"], scopable: true }),
  role("it_admin", "IT admin", "base", IT_ADMIN),
  role("view_only_admin", "View-only admin", "base", NO_AI_ACCESS(reads)),
  role("accounts_payable", "Accounts payable", "add_on", AP, { basesAllowed: ["employee", "member", "accountant"] }),
  role("accounts_receivable", "Accounts receivable", "add_on", AR, { basesAllowed: ["employee", "member", "accountant"] }),
  role("manager", "Manager", "add_on", ["read", ...ALL_ACTIONS.filter((a) => a.startsWith("approve"))], {
    basesAllowed: ["owner", "admin", "finance_lead", "member", "employee", "accountant", "it_admin", "view_only_admin"],
  }),
  role("assistant", "Assistant", "add_on", ["read", "submit_expense", "submit_pay_back", "edit_trip", "capture"], { basesAllowed: ["employee", "member"] }),
  role("guest", "Guest", "base", ["read", "submit_pay_back", "edit_trip", "capture", "manage_own_payee"]),
];

/** R5: finance lead and view-only admin are also add-ons, on these bases. */
export const ADD_ON_BASES: Readonly<Record<string, BuiltInKey[]>> = {
  finance_lead: ["employee", "accountant", "it_admin", "member"],
  view_only_admin: ["employee", "accountant", "it_admin"],
  custom: ["employee", "accountant", "it_admin"],
};

export function builtIn(key: string): BuiltInRole | undefined {
  return BUILT_IN_ROLES.find((r) => r.key === key);
}

/** R7: these bases always see every entity; only a member and a custom role can be limited. */
export const ALWAYS_WHOLE: readonly BuiltInKey[] = ["owner", "admin", "finance_lead", "accountant", "it_admin"];
