import { V2 } from "@tramp/contracts";
import { randomBody } from "../../../core/ids.js";

type PortalRecord = "portal_person" | "comment" | "supplier_change" | "supplier_bank_account" | "profile_share";

/**
 * A new id of a version 2 record this part writes: the contract's prefix (contracts/src/v2/records.ts V2_ID_PREFIX,
 * else the section-5 stores' STORE_PREFIX) and 20 random characters.
 */
export function newPortalId(record: PortalRecord): string {
  const prefix = (V2.V2_ID_PREFIX as Record<string, string | null>)[record] ?? (V2.Stores.STORE_PREFIX as Record<string, string | null>)[record];
  if (typeof prefix !== "string") throw new Error(`the record ${record} has no id prefix in the contract`);
  return `${prefix}_${randomBody(20)}`;
}
