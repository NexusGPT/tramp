import type pg from "pg";
import { accountsOf } from "./adapters/account-store.js";
import { getSupplierRow } from "./adapters/supplier-store.js";
import { dueDateFromTerms } from "./domain/dates.js";
import { formatIban } from "./domain/iban.js";

/**
 * What this part offers the payment code (svc-bills-pay owns version 1's createPaymentOrder, lead's ruling of
 * 15 Dec 2026). Two plain functions over the service's pool, so the caller needs no route of this part:
 *
 * - isSupplierPayable: "Only `active` suppliers are paid. `on_hold` refuses every new payment order. `pending` waits
 *   for its approval. `unmanaged` is paid" (vendors.md section 7). createPaymentOrder calls it BEFORE the bank call
 *   and answers 403 not_allowed with `reason` when `payable` is false (HR-SUP-04).
 * - payableAccounts: the accounts Pay may offer (SUP-11, SUP-28): `approved` or `known`, never `pending` (a new IBAN
 *   is not on Pay until its change is approved) and never `archived`.
 * - supplierDueDate: the due date of a bill with none of its own, from the supplier's payment terms (SUP-12); null
 *   when the supplier has no terms.
 */
export async function isSupplierPayable(pool: pg.Pool, organisationId: string, supplierId: string): Promise<{ payable: boolean; reason: string | null }> {
  const row = await getSupplierRow(pool, organisationId, supplierId);
  if (row === null) return { payable: false, reason: "no such supplier in this organisation" };
  const status = typeof row.status === "string" ? row.status : "active";
  if (status === "active" || status === "unmanaged") return { payable: true, reason: null };
  const why: Record<string, string> = {
    on_hold: "the supplier is on hold: release it before paying",
    pending: "the supplier waits for its approval",
    inactive: "the supplier is inactive",
  };
  return { payable: false, reason: why[status] ?? `the supplier's status is ${status}` };
}

export async function payableAccounts(pool: pg.Pool, organisationId: string, supplierId: string): Promise<Array<{ id: string | null; iban: string; state: "approved" | "known" }>> {
  const row = await getSupplierRow(pool, organisationId, supplierId);
  if (row === null) return [];
  const all = await accountsOf(pool, organisationId, supplierId);
  const rows = all.filter((a) => a.state === "approved" || a.state === "known");
  const out: Array<{ id: string | null; iban: string; state: "approved" | "known" }> = rows.map((a) => ({ id: a.id, iban: formatIban(a.iban), state: a.state === "known" ? "known" : "approved" }));
  const archived = new Set(all.filter((a) => a.state === "archived").map((a) => formatIban(a.iban)));
  for (const k of row.known_ibans) {
    const iban = formatIban(k);
    if (!out.some((a) => a.iban === iban) && !archived.has(iban)) out.push({ id: null, iban, state: "known" });
  }
  return out;
}

export async function supplierDueDate(pool: pg.Pool, organisationId: string, supplierId: string, issuedOn: string): Promise<string | null> {
  const row = await getSupplierRow(pool, organisationId, supplierId);
  return row !== null && typeof row.payment_terms_days === "number" ? dueDateFromTerms(issuedOn, row.payment_terms_days) : null;
}
