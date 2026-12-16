import type pg from "pg";
import { contactsOf, insertContact, syncSupplierEmail } from "../adapters/contact-store.js";
import { learnableDomain, newV2Id } from "../domain/basics.js";

/**
 * Rule L4 (vendors.md section 7): an address a request was SENT to becomes a contact with source `request`,
 * confirmed, and the default when the supplier has none; its domain joins `email_domains` unless it is a public mail
 * service (L6). An address the supplier already has as a contact is confirmed instead.
 */
export async function learnSentEmail(tx: pg.PoolClient, a: { organisationId: string; supplierId: string; email: string; requestId: string }): Promise<void> {
  const email = a.email.trim().toLowerCase();
  const contacts = await contactsOf(tx, a.organisationId, a.supplierId, true);
  const same = contacts.find((c) => c.email?.toLowerCase() === email);
  if (same) {
    if (!same.confirmed) await tx.query(`UPDATE supplier_contact SET confirmed = true WHERE id = $1 AND organisation_id = $2`, [same.id, a.organisationId]);
  } else {
    const isDefault = !contacts.some((c) => c.isDefault);
    await insertContact(tx, { id: newV2Id("spc"), organisationId: a.organisationId, supplierId: a.supplierId, name: null, email, phone: null, isDefault, source: "request", learnedFromId: a.requestId, confirmed: true });
    if (isDefault) await syncSupplierEmail(tx, a.organisationId, a.supplierId);
  }
  const domain = learnableDomain(email);
  if (domain !== null) {
    await tx.query(
      `UPDATE supplier SET email_domains = array_append(email_domains, $3) WHERE id = $1 AND organisation_id = $2 AND NOT ($3 = ANY(email_domains))`,
      [a.supplierId, a.organisationId, domain],
    );
  }
}
