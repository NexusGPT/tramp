import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { clearDefault, contactsOf, syncSupplierEmail, updateContact as writeContact } from "../adapters/contact-store.js";
import { parseOr400 } from "../domain/basics.js";
import { ContactBody } from "../domain/schemas.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";
import { requireEditor } from "./editor.js";

/**
 * PATCH /v1/suppliers/{supplierId}/contacts/{contactId} (SUP-04): changes a contact; `isDefault: true` picks it as
 * THE default (the former default loses it in the same write). Un-setting the default directly answers `conflict`:
 * a supplier with contacts always has one default, changed only by picking another.
 */
export async function updateContact(d: Deps, supplierId: string, contactId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(ContactBody, body);
  const { pool } = d.db;
  const { organisationId } = d.session;
  await requireEditor(d, supplierId);
  await inTransaction(pool, async (tx) => {
    const contacts = await contactsOf(tx, organisationId, supplierId, true);
    const c = contacts.find((x) => x.id === contactId);
    if (!c) throw notFound();
    if (b.isDefault === false && c.isDefault) throw new ApiFailure("conflict", "pick another contact as the default instead");
    if (b.isDefault === true && !c.isDefault) await clearDefault(tx, organisationId, supplierId);
    const { isDefault, ...rest } = b;
    await writeContact(tx, organisationId, contactId, { ...rest, ...(isDefault === true ? { isDefault: true } : {}) });
    await syncSupplierEmail(tx, organisationId, supplierId);
  });
  return { id: contactId, contacts: await contactsOf(pool, organisationId, supplierId) };
}
