import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { dropKnownIban, getAccount, setAccountState } from "../adapters/account-store.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";

/**
 * POST /v1/suppliers/{supplierId}/bank-accounts/{accountId}/archive (SUP-11): the account is never offered on Pay
 * again; a known IBAN also leaves `known_ibans` in the same write. An account already archived answers `conflict`.
 */
export async function archiveBankAccount(d: Deps, supplierId: string, accountId: string): Promise<Record<string, unknown>> {
  const { pool } = d.db;
  const { organisationId } = d.session;
  return inTransaction(pool, async (tx) => {
    const a = await getAccount(tx, organisationId, supplierId, accountId);
    if (a === null) throw notFound();
    if (a.state === "archived") throw new ApiFailure("conflict", "the account is already archived");
    if (!(await setAccountState(tx, organisationId, accountId, [a.state], "archived"))) throw new ApiFailure("conflict", "the account changed meanwhile: read it again");
    if (a.state === "known") await dropKnownIban(tx, organisationId, supplierId, a.iban);
    return { id: accountId, account: { id: accountId, state: "archived" } };
  });
}
