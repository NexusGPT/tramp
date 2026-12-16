import { notFound } from "../../../core/index.js";
import { contactsOf } from "../adapters/contact-store.js";
import { getSupplierRow } from "../adapters/supplier-store.js";
import type { Deps } from "./deps.js";

/** GET /v1/suppliers/{supplierId}/contacts (SUP-04): the supplier's contacts, the default first. */
export async function listContacts(d: Deps, supplierId: string): Promise<Record<string, unknown>> {
  const { pool } = d.db;
  if ((await getSupplierRow(pool, d.session.organisationId, supplierId)) === null) throw notFound();
  const contacts = await contactsOf(pool, d.session.organisationId, supplierId);
  return { supplierId, contacts };
}
