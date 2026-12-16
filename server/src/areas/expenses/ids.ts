import { V2 } from "@tramp/contracts";
import { randomBody } from "../../core/ids.js";

/** A new id of a version 2 record: its prefix from the contract (V2_ID_PREFIX) then 20 random lowercase letters or digits. */
export function recordId(record: V2.V2RecordName): string {
  const prefix = V2.V2_ID_PREFIX[record];
  if (prefix === null) throw new Error(`the record ${record} has no id of its own`);
  return `${prefix}_${randomBody(20)}`;
}
