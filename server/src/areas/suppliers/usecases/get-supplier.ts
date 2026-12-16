import { notFound } from "../../../core/index.js";
import { accountsOf } from "../adapters/account-store.js";
import { listChanges } from "../adapters/change-store.js";
import { contactsOf } from "../adapters/contact-store.js";
import { listContractRows } from "../adapters/contract-store.js";
import { recentBills, recentMovements, spendOf } from "../adapters/spend-store.js";
import { getSupplierRow } from "../adapters/supplier-store.js";
import { eur } from "../domain/basics.js";
import { SUP_SPEND_DAYS } from "../domain/constants.js";
import { daysLeft, shownStatus } from "../domain/contract-view.js";
import { addDays } from "../domain/dates.js";
import type { Deps } from "./deps.js";
import { accountsView, supplierView } from "./views.js";

const RECENT = 20;

/**
 * GET /v1/suppliers/{supplierId} (SUP-03): the supplier, its spend in the last SUP_SPEND_DAYS, its recent bills and
 * outgoing movements, accounts, contacts, contracts and pending changes. Bills, movements, spend and contracts count
 * ONLY the reader's entities (HR-SUP-10: a Lumen member sees Delvaux with spend €0.00 and no Aurore record). The
 * answer holds exactly one `spend`. A bill's IBAN is never part of it (HR-SUP-01).
 */
export async function getSupplier(d: Deps, supplierId: string): Promise<Record<string, unknown>> {
  const { pool } = d.db;
  const { organisationId, entityIds } = d.session;
  const row = await getSupplierRow(pool, organisationId, supplierId);
  if (row === null) throw notFound();
  const today = d.ports.clock.today();
  const since = addDays(today, -SUP_SPEND_DAYS);
  const [spend, bills, movements, accounts, contacts, contracts, changes] = await Promise.all([
    spendOf(pool, organisationId, [supplierId], entityIds, since),
    recentBills(pool, supplierId, entityIds, RECENT),
    recentMovements(pool, organisationId, supplierId, entityIds, since, RECENT),
    accountsOf(pool, organisationId, supplierId),
    contactsOf(pool, organisationId, supplierId),
    listContractRows(pool, organisationId, entityIds, { supplierId, entityId: null }),
    listChanges(pool, organisationId, { state: "pending", supplierId }),
  ]);
  return {
    supplier: supplierView(row, d.session),
    spend: eur(spend.get(supplierId) ?? 0),
    spendSince: since,
    bills: bills.map((b) => ({ id: b.id, entityId: b.entityId, number: b.number, total: eur(b.totalCents), issuedOn: b.issuedOn, dueOn: b.dueOn, stage: b.stage })),
    movements: movements.map((m) => ({ id: m.id, entityId: m.entityId, date: m.date, amount: eur(m.amountCents), counterparty: m.counterparty })),
    accounts: accountsView(row, accounts, false),
    contacts: contacts.map((c) => ({ id: c.id, name: c.name, email: c.email, phone: c.phone, isDefault: c.isDefault, source: c.source, confirmed: c.confirmed })),
    contracts: contracts.map((c) => ({ id: c.id, name: c.name, entityId: c.entityId, endOn: c.endOn, status: shownStatus(c, today), daysLeft: daysLeft(c, today) })),
    pendingChanges: changes.map((c) => ({ id: c.id, kind: c.kind, source: c.source, fields: c.fields.map((f) => f.field) })),
  };
}
