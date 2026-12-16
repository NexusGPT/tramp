import type { ContractRow } from "../adapters/contract-store.js";
import { daysLeft, daysLeftLabel, shownStatus, usePercent } from "../domain/contract-view.js";

/** An amount as W12 writes it: "€4,000.00" (another currency: "USD 4,000.00"). */
export function moneyWords(cents: number, currency: string): string {
  const amount = (cents / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency === "EUR" ? `€${amount}` : `${currency} ${amount}`;
}

/** One contract as it leaves the service (W12, W13): its stored fields plus what the service clock decides. */
export function contractView(c: ContractRow, today: string): Record<string, unknown> {
  const left = daysLeft(c, today);
  return {
    id: c.id,
    supplierId: c.supplierId,
    entityId: c.entityId,
    name: c.name,
    total: { cents: c.totalCents, currency: c.totalCurrency },
    startOn: c.startOn,
    endOn: c.endOn,
    lastDateToAct: c.lastDateToAct,
    autoRenew: c.autoRenew,
    billingRhythm: c.billingRhythm,
    status: shownStatus(c, today),
    daysLeft: left,
    daysLeftLabel: daysLeftLabel(left),
    renewalStatus: c.renewalStatus,
    snoozedUntil: c.snoozedUntil,
    renewsContractId: c.renewsContractId,
    renewsLabel: c.renewsContractId === null ? null : `Renews ${c.renewsContractId}`,
    mergedIntoId: c.mergedIntoId,
    source: c.source,
  };
}

/** The use of a contract (SUP-48): paid by bill, paid by movement, pending, against the total. */
export function useView(c: ContractRow, use: { byBill: number; byMovement: number; pending: number }): Record<string, unknown> {
  const paid = use.byBill + use.byMovement;
  const percent = usePercent(paid, c.totalCents);
  const money = (cents: number) => ({ cents, currency: c.totalCurrency });
  return {
    paidByBill: money(use.byBill),
    paidByMovement: money(use.byMovement),
    pending: money(use.pending),
    paid: money(paid),
    percent,
    label: `${moneyWords(paid, c.totalCurrency)} of ${moneyWords(c.totalCents, c.totalCurrency)} paid${percent === null ? "" : `, ${percent}%`}`,
  };
}
