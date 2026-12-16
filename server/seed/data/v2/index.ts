import { STORES } from "@tramp/contracts";
import type { SeedRecords } from "../../kit.js";
import { emptyRecords, mergeInto } from "../../kit.js";
import { mergeV2, parseV2, type V2Records } from "../../v2/kit.js";
import { v2Approvals } from "./approvals.js";
import { v2Books } from "./books.js";
import { v2Money } from "./money.js";
import { v2Movements } from "./movements.js";
import { v2DeviceRows, v2People, type SideRows } from "./people.js";
import { v2Settings } from "./settings.js";
import { v2Spend } from "./spend.js";

/**
 * Version 2's demo seed: what it adds to version 1's stores (people, suppliers, movements, documents, open items,
 * one bill), the side rows (Inès Lambert's iPhone) and the version 2 records, each parsed by its contract schema.
 */
const KEY_TO_STORE = {
  organisations: "organisation", entities: "entity", people: "person", connections: "connection", suppliers: "supplier",
  movements: "movement", documents: "document", pairs: "pair", openItems: "open_item", requests: "request",
  duplicates: "duplicate", bills: "bill", approvals: "approval", paymentOrders: "payment_order",
} as const satisfies Record<keyof SeedRecords, keyof typeof STORES>;

/** Version 2's additions to version 1's stores; each parsed by its version 1 contract schema. */
export function v2InV1Stores(): SeedRecords {
  const extra = mergeInto(mergeInto(emptyRecords(), v2People()), v2Movements());
  for (const key of Object.keys(KEY_TO_STORE) as (keyof SeedRecords)[]) {
    const schema = STORES[KEY_TO_STORE[key]];
    for (const record of extra[key] as { id: string }[]) {
      const parsed = schema.safeParse(record);
      if (!parsed.success) throw new Error(`seed v2 record ${record.id} (${key}) breaks the contract: ${parsed.error.message}`);
    }
  }
  return extra;
}

/** Version 2's records, given the whole version 1 seed (the ready codings are drawn from its October pairs). */
export function v2Records(v1: SeedRecords): V2Records {
  const all: V2Records = {};
  for (const part of [v2Spend(), v2Approvals(), v2Books(v1), v2Money(), v2Settings()]) mergeV2(all, part);
  return parseV2(all);
}

export function v2SideRows(): SideRows[] {
  return [v2DeviceRows()];
}
