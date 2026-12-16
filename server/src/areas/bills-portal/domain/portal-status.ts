/**
 * The words a supplier reads in the portal (bill-pay.md BILL-75: "Shows each status: Submitted, Received, Approved,
 * Scheduled, Paid"). A rejected bill reads "Rejected": the spec's five words name no refusal, and calling a refused
 * bill "Received" would tell the supplier something false. An archived bill is not listed (portal-lists.ts).
 * "Scheduled" means an order is in the payer's bank app; a draft order or a run not yet released promises nothing.
 */
export type BillStage = "to_check" | "to_approve" | "to_pay" | "paid" | "rejected";
/** Version 1's three order states and the four of migration 0004. */
export type OrderState = "draft" | "prepared" | "handed_to_bank_app" | "seen_on_bank" | "refused_by_bank" | "failed" | "cancelled";
/** The states a supplier sees in its payments list (draft, prepared and cancelled orders are left out). */
export type ShownOrderState = "handed_to_bank_app" | "seen_on_bank" | "refused_by_bank" | "failed";
export const SHOWN_ORDER_STATES: readonly ShownOrderState[] = ["handed_to_bank_app", "seen_on_bank", "refused_by_bank", "failed"];
export type PortalStatus = "Submitted" | "Received" | "Approved" | "Scheduled" | "Paid" | "Rejected";
export type PaymentStatus = "Scheduled" | "Paid" | "Refused by the bank" | "Failed";

/** One bill's word, from its stage and the state of its least advanced live payment order (null: none). */
export function portalStatusOf(bill: { stage: BillStage; orderState: OrderState | null }): PortalStatus {
  switch (bill.stage) {
    case "to_check":
      return "Submitted";
    case "to_approve":
      return "Received";
    case "paid":
      return "Paid";
    case "rejected":
      return "Rejected";
    case "to_pay":
      if (bill.orderState === "seen_on_bank") return "Paid";
      if (bill.orderState === "handed_to_bank_app") return "Scheduled";
      return "Approved";
  }
}

/** One payment order's word. */
export function paymentStatusOf(state: ShownOrderState): PaymentStatus {
  if (state === "seen_on_bank") return "Paid";
  if (state === "refused_by_bank") return "Refused by the bank";
  if (state === "failed") return "Failed";
  return "Scheduled";
}
