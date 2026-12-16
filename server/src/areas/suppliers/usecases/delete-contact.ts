import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { contactsOf, deleteContact as removeContact, syncSupplierEmail } from "../adapters/contact-store.js";
import { inTransaction } from "./deps.js";
import type { Deps } from "./deps.js";
import { requireEditor } from "./editor.js";

/**
 * DELETE /v1/suppliers/{supplierId}/contacts/{contactId} (SUP-04): removing the default contact is refused
 * (`conflict`) while another contact exists, until a new default is picked. The only contact may go.
 */
export async function deleteContact(d: Deps, supplierId: string, contactId: string): Promise<Record<string, unknown>> {
  const { pool } = d.db;
  const { organisationId } = d.session;
  await requireEditor(d, supplierId);
  await inTransaction(pool, async (tx) => {
    const contacts = await contactsOf(tx, organisationId, supplierId, true);
    const c = contacts.find((x) => x.id === contactId);
    if (!c) throw notFound();
    if (c.isDefault && contacts.length > 1) throw new ApiFailure("conflict", "this is the default contact: pick another default first");
    await removeContact(tx, organisationId, contactId);
    await syncSupplierEmail(tx, organisationId, supplierId);
  });
  return { id: contactId, deleted: true, contacts: await contactsOf(pool, organisationId, supplierId) };
}
