import { at } from "../../kit.js";
import { money, rate, signed, type V2Records } from "../../v2/kit.js";
import { AURORE, AURORE_IBAN, CAMILLE, LUMEN, LUMEN_IBAN, MARC, ORG } from "../group.js";
import { V2ID } from "./ids.js";

/**
 * Money records of version 2 (invented, cash-forecast.md, multi-entity.md, ai-cost.md, receivables.md and
 * procurement.md section 10): the forecasts and balances of CASH-2 (as CASH-1.4 leaves them: week 2 of Aurore at
 * €3,987.09 under the €10,000.00 floor), the exchange rates of AIC-4 and ENT-2, the two customers and their open
 * invoices of INV-2. Purchase order LUM-PO-0007 comes with its bill at PUR-2's start (steps-books.ts).
 */
const base = { organisationId: ORG };
const READ_AT = at("2026-11-17", "09:12");
const WEEKS = ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01", "2027-02-08"];

/** 13 weeks: flows by week index (cents, negative = out), closing balances carried from the start balance. */
function weeks(start: number, flows: Record<number, number>) {
  let closing = start;
  return WEEKS.map((weekStart, i) => {
    const flow = flows[i] ?? 0;
    closing += flow;
    return { weekStart, moneyIn: Math.max(flow, 0), moneyOut: Math.max(-flow, 0), closing };
  });
}

const invoice = (id: string, customerId: string, contactId: string, number: string, invoiceDate: string, dueDate: string, subtotal: number, vat: number, reference: string) => ({
  ...base, id, entityId: AURORE, customerId, contactId, number, seriesId: null, poNumber: null, termsDays: 30, invoiceDate, dueDate, currency: "EUR",
  subtotal: money(subtotal), vatTotal: money(vat), total: money(subtotal + vat), openAmount: money(subtotal + vat), state: "open", structuredReference: reference,
  paymentMethods: ["transfer"], cc: null, memo: null, footer: null, sentMessageId: null, sentAt: at(invoiceDate, "10:00"), sentBy: CAMILLE, remindersPaused: false,
  source: "form", sourceDocumentIds: [], billingScheduleId: null, pdfFileKey: null, ublFileKey: null, paymentLinkTokenSha256: null, createdBy: CAMILLE, syncState: "not_ready", syncError: null,
});

export function v2Money(): V2Records {
  return {
    balance_snapshot: [
      { ...base, id: V2ID.balanceAurore, entityId: AURORE, bankAccountIban: AURORE_IBAN, onDate: "2026-11-17", current: signed(1842055), available: signed(1842055), readAt: READ_AT },
      { ...base, id: V2ID.balanceLumen, entityId: LUMEN, bankAccountIban: LUMEN_IBAN, onDate: "2026-11-17", current: signed(4106020), available: signed(4106020), readAt: READ_AT },
    ],
    cash_forecast: [
      { ...base, id: V2ID.forecastAurore, entityId: AURORE, cashAccountId: V2ID.cashAccountAurore, computedAt: at("2026-11-17", "09:20"), startBalance: signed(1842055), startReadAt: READ_AT,
        weeks: weeks(1842055, { 1: -1280000 - 163346, 2: 650000, 5: -1280000, 10: -1280000 }),
        lines: [
          { week: 2, kind: "repeat", label: "SD Worx (repeat)", amount: -1280000 },
          { week: 2, kind: "bill", label: "Delvaux Transport & Logistique BVBA", billId: "bill_dt2026118", stage: "to_approve", amount: -163346 },
          { week: 3, kind: "cash_input", label: "Subsidy Région wallonne", amount: 650000 },
        ],
        settingsHash: "floor:1000000;bills:to_pay,to_approve" },
      { ...base, id: V2ID.forecastLumen, entityId: LUMEN, cashAccountId: V2ID.cashAccountLumen, computedAt: at("2026-11-17", "09:20"), startBalance: signed(4106020), startReadAt: READ_AT,
        weeks: weeks(4106020, {}), lines: [], settingsHash: "floor:1000000;bills:to_pay" },
    ],
    fx_rate: [
      { id: V2ID.fxUsd1102, currency: "USD", rateDate: "2026-11-02", perEuro: rate(1082251, "USD", "euro"), source: "ecb", readAt: at("2026-11-02", "16:30") },
      { id: V2ID.fxUsd1103, currency: "USD", rateDate: "2026-11-03", perEuro: rate(1079200, "USD", "euro"), source: "ecb", readAt: at("2026-11-03", "16:30") },
      { id: V2ID.fxChf1116, currency: "CHF", rateDate: "2026-11-16", perEuro: rate(931200, "CHF", "euro"), source: "ecb", readAt: at("2026-11-16", "16:30") },
    ],
    customer: [
      { ...base, id: V2ID.customerVerhaegen, entityId: AURORE, name: "Atelier Verhaegen SRL", displayName: "Atelier Verhaegen", vatNumber: null, companyNumber: null, vatTreatment: "standard", exemptionReason: null,
        billingAddress: { street: "Rue des Ateliers 4", postcode: "5000", city: "Namur", country: "BE" }, shippingAddress: null, language: "fr", termsDays: 30, defaultCc: null,
        knownPayerIbans: ["BE00 0000 0000 6050"], accountingRef: null, state: "active" },
      { ...base, id: V2ID.customerDufour, entityId: AURORE, name: "Cabinet Dufour SRL", displayName: "Cabinet Dufour", vatNumber: null, companyNumber: null, vatTreatment: "standard", exemptionReason: null,
        billingAddress: { street: "Avenue Louise 120", postcode: "1050", city: "Bruxelles", country: "BE" }, shippingAddress: null, language: "fr", termsDays: 30, defaultCc: null,
        knownPayerIbans: null, accountingRef: null, state: "active" },
    ],
    customer_contact: [
      { ...base, id: "cuc_verhsofie1", entityId: AURORE, customerId: V2ID.customerVerhaegen, email: "sofie@verhaegen.example", firstName: "Sofie", lastName: "Verhaegen", phone: null, isPrimary: true },
      { ...base, id: "cuc_dufourluc1", entityId: AURORE, customerId: V2ID.customerDufour, email: "luc@dufour.example", firstName: "Luc", lastName: "Dufour", phone: null, isPrimary: true },
    ],
    cash_account: [
      { ...base, id: V2ID.cashAccountAurore, entityId: AURORE, bankAccountIban: AURORE_IBAN, connectionId: "con_aurorebank", fundsKinds: ["bill", "card", "pay_back", "repeating_fee"], billStages: ["to_pay", "to_approve"],
        floor: money(1000000), alertUnder: money(1000000), alertOver: null, forecastAlertOn: true, leftOutOfTotal: false },
      { ...base, id: V2ID.cashAccountLumen, entityId: LUMEN, bankAccountIban: LUMEN_IBAN, connectionId: "con_lumenbank", fundsKinds: ["bill", "card", "pay_back", "repeating_fee"], billStages: ["to_pay"],
        floor: money(1000000), alertUnder: money(1000000), alertOver: null, forecastAlertOn: true, leftOutOfTotal: false },
    ],
    cash_input: [{ ...base, id: "cin_subsidy01", entityId: AURORE, cashAccountId: V2ID.cashAccountAurore, direction: "in", amount: money(650000), onDate: "2026-12-04", repeat: "none",
      repeatUntil: null, label: "Subsidy Région wallonne", cashCategoryId: null, supplierId: null, source: "person", createdBy: MARC, removedAt: null, removedBy: null }],
    invoice: [
      invoice(V2ID.invoice38, V2ID.customerVerhaegen, "cuc_verhsofie1", "AUR-2026-0038", "2026-10-20", "2026-11-19", 50000, 10500, "+++202/6003/80011+++"),
      invoice(V2ID.invoice31, V2ID.customerDufour, "cuc_dufourluc1", "AUR-2026-0031", "2026-10-01", "2026-10-31", 200000, 42000, "+++202/6003/10087+++"),
    ],
  };
}
