import { STORES } from "@tramp/contracts";
import type { SeedRecords } from "../kit.js";
import { emptyRecords, mergeInto } from "../kit.js";
import { auroreBillRecords } from "./aurore-bills.js";
import { auroreOpenRecords } from "./aurore-open.js";
import { centresRecords } from "./centres.js";
import { fillerRecords, testSuppliers } from "./filler.js";
import type { FillerPlan } from "./filler.js";
import { AURORE, AURORE_IBAN, CAMILLE, COBALT, COBALT_IBAN, groupRecords, LUMEN, LUMEN_IBAN, SOFIA, YANN } from "./group.js";
import { otherOrganisationRecords } from "./others.js";

/**
 * Generated matched payments per centre and month. November counts close each centre's share exactly:
 * Aurore 8 drawn + 56 = 64 payments (4 open: 60 matched), Lumen 2 + 58 = 60, Cobalt 1 + 68 = 69.
 */
const FILLERS: FillerPlan[] = [
  { code: "aur", refCode: "101", entityId: AURORE, accountIban: AURORE_IBAN, memberId: CAMILLE, month: "2026-11", count: 56, amountOffset: 0 },
  { code: "aur", refCode: "101", entityId: AURORE, accountIban: AURORE_IBAN, memberId: CAMILLE, month: "2026-10", count: 10, amountOffset: 300_000 },
  { code: "lum", refCode: "202", entityId: LUMEN, accountIban: LUMEN_IBAN, memberId: SOFIA, month: "2026-11", count: 58, amountOffset: 11 },
  { code: "lum", refCode: "202", entityId: LUMEN, accountIban: LUMEN_IBAN, memberId: SOFIA, month: "2026-10", count: 8, amountOffset: 300_011 },
  { code: "cob", refCode: "303", entityId: COBALT, accountIban: COBALT_IBAN, memberId: YANN, month: "2026-11", count: 68, amountOffset: 23 },
  { code: "cob", refCode: "303", entityId: COBALT, accountIban: COBALT_IBAN, memberId: YANN, month: "2026-10", count: 8, amountOffset: 300_023 },
];

const KEY_TO_STORE = {
  organisations: "organisation", entities: "entity", people: "person", connections: "connection", suppliers: "supplier",
  movements: "movement", documents: "document", pairs: "pair", openItems: "open_item", requests: "request",
  duplicates: "duplicate", bills: "bill", approvals: "approval", paymentOrders: "payment_order",
} as const satisfies Record<keyof SeedRecords, keyof typeof STORES>;

/** The whole demo seed; every record is parsed by its contract schema, and a bad one stops the seed by its id. */
export function demoRecords(): SeedRecords {
  const all = emptyRecords();
  mergeInto(all, groupRecords());
  mergeInto(all, { suppliers: testSuppliers() });
  mergeInto(all, auroreOpenRecords());
  mergeInto(all, auroreBillRecords());
  mergeInto(all, centresRecords());
  for (const plan of FILLERS) mergeInto(all, fillerRecords(plan));
  mergeInto(all, otherOrganisationRecords());
  for (const key of Object.keys(KEY_TO_STORE) as (keyof SeedRecords)[]) {
    const schema = STORES[KEY_TO_STORE[key]];
    const seen = new Set<string>();
    for (const record of all[key] as { id: string }[]) {
      const parsed = schema.safeParse(record);
      if (!parsed.success) throw new Error(`seed record ${record.id} (${key}) breaks the contract: ${parsed.error.message}`);
      if (seen.has(record.id)) throw new Error(`seed record id ${record.id} (${key}) appears twice`);
      seen.add(record.id);
    }
  }
  return all;
}
