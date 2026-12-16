import type { Session } from "../../../ports/context.js";
import type { AccountRow } from "../adapters/account-store.js";
import type { ChangeRow } from "../adapters/change-store.js";
import type { SupplierRow } from "../adapters/supplier-store.js";
import { readsAll } from "../domain/basics.js";
import { formatIban, maskIban, sameIban } from "../domain/iban.js";

/**
 * How a supplier and its accounts leave the service. Two rules hold everywhere:
 * - a person's national number is a key ONLY for a finance lead or an accountant (HR-SUP-08: a member's answer has
 *   no `nationalNumber` field at all);
 * - an IBAN not yet approved is shown masked on the supplier (HR-SUP-01: a bill's or a form's new account is never
 *   shown as the supplier's account); the full IBAN of a pending account is read on its change only.
 */
export function supplierView(row: SupplierRow, session: Session): Record<string, unknown> {
  const v: Record<string, unknown> = {
    id: row.id,
    name: row.name,
    email: row.email,
    emailDomains: row.email_domains,
    status: typeof row.status === "string" ? row.status : "active",
    kind: typeof row.kind === "string" ? row.kind : "company",
    vatNumber: typeof row.vat_number === "string" ? row.vat_number : null,
    paymentTermsDays: typeof row.payment_terms_days === "number" ? row.payment_terms_days : null,
    defaultEntityId: typeof row.default_entity_id === "string" ? row.default_entity_id : null,
    hold: row.held_at ? { by: row.held_by ?? null, at: String(row.held_at), reason: row.hold_reason ?? null } : null,
  };
  if (readsAll(session) && typeof row.national_number === "string") v.nationalNumber = row.national_number;
  return v;
}

/** One account as the supplier shows it: approved and known accounts in full, any other masked. */
export function accountView(a: AccountRow, fullPending: boolean): Record<string, unknown> {
  const full = a.state === "known" || a.state === "approved" || fullPending;
  return {
    id: a.id,
    iban: full ? formatIban(a.iban) : maskIban(a.iban),
    holderName: a.holderName,
    state: a.state,
    source: a.source,
    firstPaidOn: a.firstPaidOn,
    lastPaidOn: a.lastPaidOn,
  };
}

/**
 * The accounts of a supplier: its rows, plus each IBAN of version 1's `known_ibans` that has no row yet (an account
 * seen paid before this part existed: state `known`, source `bank_seen`).
 */
export function accountsView(row: SupplierRow, accounts: AccountRow[], fullPending: boolean): Array<Record<string, unknown>> {
  const out = accounts.map((a) => accountView(a, fullPending));
  for (const k of row.known_ibans) {
    if (accounts.some((a) => sameIban(a.iban, k))) continue;
    out.push({ id: null, iban: formatIban(k), holderName: null, state: "known", source: "bank_seen", firstPaidOn: null, lastPaidOn: null });
  }
  return out;
}

/** A change as its reader sees it: a member who did not ask it sees a proposed IBAN masked. */
export function changeView(c: ChangeRow, session: Session): Record<string, unknown> {
  const own = c.requestedBy === session.personId;
  const fields = c.fields.map((f) => {
    if (readsAll(session) || own) return f;
    if (f.field === "iban" && typeof f.new === "string") return { ...f, new: maskIban(f.new) };
    const v = f.field === "bank_account" ? (f.new as { iban?: unknown } | null) : null;
    return typeof v?.iban === "string" ? { ...f, new: { ...v, iban: maskIban(v.iban) } } : f;
  });
  return { id: c.id, supplierId: c.supplierId, kind: c.kind, fields, source: c.source, requestedBy: c.requestedBy, state: c.state };
}
