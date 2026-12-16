import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { clearDefault, contactsOf, insertContact, syncSupplierEmail } from "../adapters/contact-store.js";
import { getSupplierRow } from "../adapters/supplier-store.js";
import { newV2Id, parseOr400 } from "../domain/basics.js";
import { ContactBody } from "../domain/schemas.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";
import { requireEditor } from "./editor.js";

/**
 * POST /v1/suppliers/{supplierId}/contacts (SUP-04): a contact, with or without an email. The first contact, or one
 * sent with isDefault, becomes the default (one per supplier); `supplier.email` follows the default's email.
 */
export async function addContact(d: Deps, supplierId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(ContactBody, body);
  if (!b.name && !b.email && !b.phone) throw new ApiFailure("invalid", "a contact needs a name, an email or a phone");
  const { pool } = d.db;
  const { organisationId } = d.session;
  if ((await getSupplierRow(pool, organisationId, supplierId)) === null) throw notFound();
  await requireEditor(d, supplierId);
  const id = newV2Id("spc");
  await inTransaction(pool, async (tx) => {
    const existing = await contactsOf(tx, organisationId, supplierId, true);
    const isDefault = existing.length === 0 || b.isDefault === true;
    if (isDefault) await clearDefault(tx, organisationId, supplierId);
    await insertContact(tx, { id, organisationId, supplierId, name: b.name ?? null, email: b.email ?? null, phone: b.phone ?? null, isDefault, source: "person", learnedFromId: null, confirmed: true });
    if (isDefault) await syncSupplierEmail(tx, organisationId, supplierId);
  });
  return { id, contacts: await contactsOf(pool, organisationId, supplierId) };
}
