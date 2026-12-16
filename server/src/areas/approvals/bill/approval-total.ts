import type { Bill } from "@tramp/contracts";
import type { Session } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { notFound } from "../../../core/index.js";
import type { Q } from "../domain/subjects.js";
import { BILL_SELECT, billOf, sqlOn, thresholdTotal, type BillRowDb } from "./v1.js";

/**
 * The total a bill's approval compares (docs/CORE-SEAMS-V2.md "A foreign bill on version 1 screens" and "A foreign
 * bill with no exchange rate at approval"). Version 1's rows label every total as euros (domain/approval/bill-rows.ts);
 * a foreign bill's total is its own amount in its own currency. Here it becomes the euro value at the ECB rate of the
 * bill's date (its issue date, else the day it was added; the last rate on or before it, version 1's thresholdTotal
 * through the fx port). With no rate it keeps its own amount and currency: version 1's chain then gives two steps
 * (isAtOrAboveThreshold never compares two currencies) and `why` says so. A euro bill is unchanged.
 */
export interface ApprovalBills {
  bills: Bill[];
  /** Per bill id: why its total could not be put in euros (two steps). */
  why: Map<string, string>;
}

const brusselsDay = (at: Date | string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" }).format(new Date(at));
const foreign = (r: BillRowDb) => r.total_cents !== null && r.total_currency !== null && r.total_currency !== undefined && r.total_currency !== "EUR";

export async function approvalBillsOf(rows: readonly BillRowDb[]): Promise<ApprovalBills> {
  const why = new Map<string, string>();
  const bills: Bill[] = [];
  for (const r of rows) {
    const bill = billOf(r);
    if (!foreign(r)) {
      bills.push(bill);
      continue;
    }
    const currency = String(r.total_currency);
    const date = r.issued_on ?? brusselsDay(r.created_at);
    const own = { cents: Number(r.total_cents), currency };
    let converted: Awaited<ReturnType<typeof thresholdTotal>>;
    try {
      converted = await thresholdTotal({ total: own, issuedOn: date }, "EUR");
    } catch (e) {
      if (!(e instanceof ApiFailure && e.code === "not_built")) throw e;
      converted = { total: own, rateId: null, rateDate: null, why: "no exchange rate service" };
    }
    if (converted.why !== null) why.set(r.id, `no ${currency} exchange rate for ${date}: two steps`);
    bills.push({ ...bill, total: converted.total as Bill["total"] });
  }
  return { bills, why };
}

/** One bill of the caller's scope, as its approval reads it (a draft still missing a field is refused, as version 1). */
export async function scopedApprovalBill(q: Q, session: Session, billId: string, lock = false): Promise<{ bill: Bill; why: string | null }> {
  const rows = await sqlOn(q)<BillRowDb>(`${BILL_SELECT} WHERE id = $1 AND entity_id = ANY($2::text[])${lock ? " FOR UPDATE" : ""}`, [billId, session.entityIds]);
  const row = rows[0];
  if (row === undefined) throw notFound();
  // version 1's draft fields, named as version 1 names them (get-bill.ts scopedBill)
  const missing = ([["number", "number"], ["total_cents", "total"], ["due_on", "dueOn"], ["iban", "iban"]] as const).filter(([k]) => row[k] === null).map(([, name]) => name);
  if (missing.length > 0) throw new ApiFailure("invalid", `this bill is a draft still missing: ${missing.join(", ")}`, { fields: missing.map((f) => ({ path: `/bill/${f}`, problem: "required" })) });
  const { bills, why } = await approvalBillsOf([row]);
  return { bill: bills[0]!, why: why.get(billId) ?? null };
}

/** One amount as an approval compares it: the euro value at the rate of `issuedOn` (else the day it was added), or itself with no rate. */
export async function amountForApproval(own: { cents: number; currency: string }, issuedOn: string | null, createdAt: Date | string): Promise<{ cents: number; currency: string }> {
  if (own.currency === "EUR") return own;
  try {
    return (await thresholdTotal({ total: own, issuedOn: issuedOn ?? brusselsDay(createdAt) }, "EUR")).total;
  } catch (e) {
    if (e instanceof ApiFailure && e.code === "not_built") return own;
    throw e;
  }
}
