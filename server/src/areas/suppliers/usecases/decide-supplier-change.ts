import type pg from "pg";
import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { accountsOf, setAccountState } from "../adapters/account-store.js";
import { accountOfChange, decideChange, getChange } from "../adapters/change-store.js";
import type { ChangeRow } from "../adapters/change-store.js";
import { settlePending, updateSupplier } from "../adapters/supplier-store.js";
import { parseOr400 } from "../domain/basics.js";
import { sameIban } from "../domain/iban.js";
import { DecideBody } from "../domain/schemas.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";
import { changeView } from "./views.js";

/** The supplier columns a change from a form or an import may set when approved (never a bank account: see below). */
const FIELD_COLUMN: Record<string, string> = { name: "name", vatNumber: "vat_number" };

/**
 * POST /v1/supplier-changes/{changeId}/decision (SUP-30), right `approve_supplier_change`. Separation of duties, a
 * rule no policy switches off: nobody decides their own change (`not_allowed`, HR-SUP-03). On approve, a proposed
 * account becomes `approved` (never `known`: only a payment seen on the bank does that, rule L1), a new supplier
 * becomes `active`, and plain fields are written. On reject, the proposed account is archived. A change no longer
 * pending answers `conflict`.
 */
export async function decideSupplierChange(d: Deps, changeId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(DecideBody, body);
  const { pool } = d.db;
  const { organisationId, personId } = d.session;
  const decided = await inTransaction(pool, async (tx) => {
    const c = await getChange(tx, organisationId, changeId, true);
    if (c === null) throw notFound();
    if (c.requestedBy === personId) throw new ApiFailure("not_allowed", "nobody approves or rejects their own supplier change (separation of duties)");
    if (c.state !== "pending") throw new ApiFailure("conflict", `the change is already ${c.state}`);
    if (b.decision === "approve") await apply(tx, organisationId, c);
    else await undo(tx, organisationId, c);
    const state: ChangeRow["state"] = b.decision === "approve" ? "approved" : "rejected";
    if (!(await decideChange(tx, organisationId, changeId, state === "approved" ? "approved" : "rejected"))) throw new ApiFailure("conflict", "the change was decided meanwhile");
    const after: ChangeRow = { ...c, state };
    return after;
  });
  return { id: changeId, change: changeView(decided, d.session) };
}

/**
 * The pending account a change proposes: by its id (this part's changes), else by its IBAN among the supplier's
 * pending accounts (the demo seed's change `sch_dtiban01` names only the IBAN). Null when the change proposes none.
 */
async function proposedAccount(tx: pg.PoolClient, organisationId: string, c: ChangeRow): Promise<string | null> {
  const a = accountOfChange(c);
  if (a === null || c.supplierId === null) return null;
  if (a.accountId !== null) return a.accountId;
  const pending = (await accountsOf(tx, organisationId, c.supplierId)).find((x) => x.state === "pending" && sameIban(x.iban, a.iban));
  return pending?.id ?? null;
}

async function apply(tx: pg.PoolClient, organisationId: string, c: ChangeRow): Promise<void> {
  const accountId = await proposedAccount(tx, organisationId, c);
  if (accountOfChange(c) !== null && (accountId === null || !(await setAccountState(tx, organisationId, accountId, ["pending"], "approved")))) {
    throw new ApiFailure("conflict", "the proposed account is no longer pending (archived meanwhile)");
  }
  if (c.supplierId === null) return;
  // a decided creation moves only a pending supplier: a held one stays held, its release then follows the decision
  if (c.kind === "create") await settlePending(tx, organisationId, c.supplierId, "active");
  const set: Record<string, unknown> = {};
  for (const f of c.fields) {
    const column = FIELD_COLUMN[f.field];
    if (column !== undefined && typeof f.new === "string") set[column] = f.new;
  }
  await updateSupplier(tx, organisationId, c.supplierId, set);
}

async function undo(tx: pg.PoolClient, organisationId: string, c: ChangeRow): Promise<void> {
  const accountId = await proposedAccount(tx, organisationId, c);
  if (accountId !== null) await setAccountState(tx, organisationId, accountId, ["pending"], "archived");
  if (c.kind === "create" && c.supplierId !== null) await settlePending(tx, organisationId, c.supplierId, "inactive");
}
