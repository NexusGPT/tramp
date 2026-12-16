import { notFound } from "../../../core/index.js";
import { getSupplierRow } from "../adapters/supplier-store.js";
import { parseOr400 } from "../domain/basics.js";
import { AccountInput } from "../domain/schemas.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";
import { proposeAccount } from "./propose-account.js";

/**
 * POST /v1/suppliers/{supplierId}/bank-accounts (SUP-11), right `change_supplier_payment`: a new account, always
 * `pending` behind one supplier change that its requester cannot approve (SUP-30, HR-SUP-03). Answers the account
 * and the change ids; nothing is live on Pay until the change is approved (SUP-28).
 */
export async function addBankAccount(d: Deps, supplierId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(AccountInput, body);
  const { pool } = d.db;
  const { organisationId, personId } = d.session;
  if ((await getSupplierRow(pool, organisationId, supplierId)) === null) throw notFound();
  const made = await inTransaction(pool, (tx) =>
    proposeAccount(tx, { organisationId, supplierId, iban: b.iban, holderName: b.holderName ?? null, bic: b.bic ?? null, source: "person", requestedBy: personId }),
  );
  return { id: made.accountId, account: { id: made.accountId, iban: made.iban, holderName: b.holderName ?? null, state: "pending", source: "person" }, change: { id: made.changeId, state: "pending" } };
}
