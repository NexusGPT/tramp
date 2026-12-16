import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getSupplierRow, updateSupplier } from "../adapters/supplier-store.js";
import { learnableDomain, parseOr400, readsAll } from "../domain/basics.js";
import { EditSupplierBody } from "../domain/schemas.js";
import type { Deps } from "./deps.js";
import { requireOwner } from "./owners.js";
import { supplierView } from "./views.js";

/** The fields only a finance lead changes (vendors.md section 7: payment and tax details). */
const FINANCE_ONLY = new Set(["vatNumber", "nationalNumber", "paymentTermsDays"]);

/**
 * PATCH /v1/suppliers/{supplierId} (SUP-19), right `edit_own_supplier`: a finance lead edits any supplier; anyone
 * else only a supplier they own (SUP-54: another one answers not_found) and never a payment or tax field
 * (`not_allowed`). Bank accounts never change here: they go through a change (bankAccountsSupplier).
 */
export async function editSupplier(d: Deps, supplierId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(EditSupplierBody, body);
  const { pool } = d.db;
  const { organisationId } = d.session;
  const row = await getSupplierRow(pool, organisationId, supplierId);
  if (row === null) throw notFound();
  const finance = readsAll(d.session) && d.session.access.role === "finance_lead";
  if (!finance) {
    await requireOwner(d, supplierId);
    const touched = Object.keys(b).filter((k) => FINANCE_ONLY.has(k));
    if (touched.length > 0) throw new ApiFailure("not_allowed", `only a finance lead changes ${touched.join(", ")}`);
  }
  const set: Record<string, unknown> = {};
  if (b.name !== undefined) set.name = b.name;
  if (b.email !== undefined) {
    set.email = b.email;
    const domain = b.email ? learnableDomain(b.email) : null;
    if (domain && !row.email_domains.includes(domain)) set.email_domains = [...row.email_domains, domain];
  }
  if (b.vatNumber !== undefined) {
    set.vat_number = b.vatNumber;
  }
  if (b.nationalNumber !== undefined) {
    set.national_number = b.nationalNumber;
  }
  if (b.paymentTermsDays !== undefined) {
    set.payment_terms_days = b.paymentTermsDays;
  }
  await updateSupplier(pool, organisationId, supplierId, set);
  const after = await getSupplierRow(pool, organisationId, supplierId);
  if (after === null) throw notFound();
  return { id: supplierId, supplier: supplierView(after, d.session) };
}
