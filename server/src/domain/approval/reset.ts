import type { Bill, BillStage, Money } from "@tramp/contracts";
import { sameIban } from "./warnings.js";
import { err, ok, type Result } from "./types.js";

/** The part of a correction (CorrectBillBody) that can reset the chain. Absent = unchanged. */
export interface ChainChange {
  supplierId?: string | undefined;
  total?: Money | undefined;
  iban?: string | undefined;
}

export type ResetField = "supplierId" | "total" | "iban";

/**
 * Which of supplier, total and bank account a correction really changes (R-012).
 * A value equal to the current one is no change: "BE34 0019…" sent again with other spacing resets nothing.
 * Number, due date and reference never reset the chain.
 */
export function resettingFields(bill: Pick<Bill, "supplierId" | "total" | "iban">, change: ChainChange): ResetField[] {
  const fields: ResetField[] = [];
  if (change.supplierId !== undefined && change.supplierId !== bill.supplierId) fields.push("supplierId");
  if (change.total !== undefined && (change.total.cents !== bill.total.cents || change.total.currency !== bill.total.currency)) {
    fields.push("total");
  }
  if (change.iban !== undefined && !sameIban(change.iban, bill.iban)) fields.push("iban");
  return fields;
}

export function changeResetsApprovals(bill: Pick<Bill, "supplierId" | "total" | "iban">, change: ChainChange): boolean {
  return resettingFields(bill, change).length > 0;
}

/** Every approval row not yet reset: all of them are voided, rejections included ("resets every approval"). */
export function approvalsToReset<A extends { id: string; reset: boolean }>(approvals: readonly A[]): string[] {
  return approvals.filter((a) => !a.reset).map((a) => a.id);
}

export type ResetRefusal = { code: "conflict"; stage: "paid" | "rejected"; message: string };

/**
 * The stage after a reset: the chain starts again from step 1.
 * to_check stays to_check · to_approve stays to_approve · to_pay goes back to to_approve.
 * A paid or rejected bill is closed: a correction that would reset it is refused (conflict).
 */
export function stageAfterReset(stage: BillStage): Result<BillStage, ResetRefusal> {
  switch (stage) {
    case "to_check":
      return ok("to_check");
    case "to_approve":
    case "to_pay":
      return ok("to_approve");
    case "paid":
      return err({ code: "conflict", stage: "paid", message: "This bill is paid: its supplier, total or bank account cannot change." });
    case "rejected":
      return err({ code: "conflict", stage: "rejected", message: "This bill is rejected: its supplier, total or bank account cannot change." });
  }
}
