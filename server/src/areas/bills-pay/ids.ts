import { V2 } from "@tramp/contracts";
import { randomBody } from "../../core/ids.js";

/** A new id of a version 2 record: its prefix from V2_ID_PREFIX, then 20 random lowercase letters or digits (as core newId). */
export function v2Id(record: "payment_batch" | "supplier_credit" | "credit_use" | "outside_fee_payment"): string {
  const prefix = V2.V2_ID_PREFIX[record];
  if (prefix === null || prefix === undefined) throw new Error(`the record ${record} has no id prefix in V2_ID_PREFIX`);
  return `${prefix}_${randomBody(20)}`;
}
