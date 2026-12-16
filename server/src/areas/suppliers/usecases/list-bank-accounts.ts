import { notFound } from "../../../core/index.js";
import { accountsOf } from "../adapters/account-store.js";
import { getSupplierRow } from "../adapters/supplier-store.js";
import { readsAll } from "../domain/basics.js";
import type { Deps } from "./deps.js";
import { accountsView } from "./views.js";

/**
 * GET /v1/suppliers/{supplierId}/bank-accounts (SUP-11): every account with its state. A finance lead or an
 * accountant reads a pending IBAN in full (to check it before approving); anyone else sees it masked.
 */
export async function listBankAccounts(d: Deps, supplierId: string): Promise<Record<string, unknown>> {
  const { pool } = d.db;
  const row = await getSupplierRow(pool, d.session.organisationId, supplierId);
  if (row === null) throw notFound();
  const accounts = await accountsOf(pool, d.session.organisationId, supplierId);
  return { supplierId, accounts: accountsView(row, accounts, readsAll(d.session)) };
}
