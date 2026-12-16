import type pg from "pg";
import { registerRolePolicy } from "../../core/access.js";
import type { CoreDatabase } from "../../core/index.js";
import { registerScopeResolver } from "../../ports/v2/index.js";
import type { ScopeResolver } from "../../ports/v2/index.js";
import { contractInScope } from "./adapters/contract-store.js";

const poolOf = (db: unknown): pg.Pool => (db as CoreDatabase).pool;

/** The organisation-level stores of this part's path ids, by path name: the table and the id prefix it holds. */
const ORGANISATION_RECORDS = {
  changeId: { table: "supplier_change", prefix: "sch" },
  accountId: { table: "supplier_bank_account", prefix: "sba" },
  contactId: { table: "supplier_contact", prefix: "spc" },
  duplicateId: { table: "supplier_duplicate", prefix: "sdu" },
  fieldId: { table: "supplier_field", prefix: "sfd" },
  groupId: { table: "supplier_group", prefix: "sgr" },
  fileId: { table: "supplier_file", prefix: "sfl" },
  uploadId: { table: "contract_upload", prefix: "cub" },
} as const;

function inOrganisation(table: string): ScopeResolver {
  // the table name comes from the constant above, never from a request
  return async ({ id, session, db }) => ((await poolOf(db).query(`SELECT 1 FROM ${table} WHERE id = $1 AND organisation_id = $2`, [id, session.organisationId])).rowCount ?? 0) > 0;
}

/**
 * The scope resolvers of this part's path ids (server/src/ports/v2/scope.ts), each registered for THIS part's id
 * prefix only, so another part's ids of the same path name ({fieldId} of coding, {groupId} of approvals, budgets,
 * pay-backs and roles, {fileId} of sheets, {uploadId} of bills-intake) keep their own resolver. A record of another
 * organisation, a contract of an entity outside the reader's scope, or a record that does not exist answers false:
 * the core answers 404 with the body of a missing record (HR-SUP-15).
 */
export const RESOLVERS: Array<{ param: string; prefix: string; resolver: ScopeResolver }> = [
  { param: "contractId", prefix: "ctr", resolver: async ({ id, session, db }) => contractInScope(poolOf(db), session.organisationId, session.entityIds, id) },
  ...Object.entries(ORGANISATION_RECORDS).map(([param, r]) => ({ param, prefix: r.prefix, resolver: inOrganisation(r.table) })),
];

/**
 * The supplier actions a MEMBER holds (vendors.md section 6: add_supplier, edit_own_supplier, add_contract) plus
 * change_supplier_payment: a member who reads a supplier may PROPOSE a bank account, which is only ever a pending
 * change that someone else approves (HR-SUP-03, SUP-30). Every other question is passed on ("abstain"). An area
 * default: order 10, after any custom role of security-roles.md (negative orders). The "own" half of
 * edit_own_supplier is checked per record.
 */
const MEMBER_SUPPLIER_ACTIONS = new Set(["add_supplier", "edit_own_supplier", "add_contract", "change_supplier_payment"]);

let registered = false;

/** Registers this part's resolvers and role policy once per process (the route file calls it at every app build). */
export function ensureSupplierRegistry(): void {
  if (registered) return;
  registered = true;
  for (const r of RESOLVERS) {
    try {
      registerScopeResolver(r.param, r.resolver, { prefixes: [r.prefix] });
    } catch (error) {
      // Another part registered the same name and prefix first: its resolver decides (logged, never silent).
      console.error(`[svc-suppliers] scope resolver {${r.param}} ${r.prefix}_ not registered: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  registerRolePolicy({
    name: "suppliers-member-defaults",
    order: 10,
    decide: ({ session, action }) => (session.access.role === "member" && MEMBER_SUPPLIER_ACTIONS.has(action) ? "allow" : "abstain"),
  });
}
