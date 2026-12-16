import type pg from "pg";
import { insertDuplicate, lookAlikes, nameKey } from "../adapters/duplicate-store.js";
import { newV2Id } from "../domain/basics.js";

/** How sure each reason makes a duplicate (SUP-21 `confidence`, 0 to 100) `[proposed]`. */
const CONFIDENCE: Record<string, number> = { vat_number: 95, iban: 90, email_domain: 70, name_ai: 60 };

/**
 * After a supplier is added: each supplier of the SAME organisation that looks like it becomes one open
 * `supplier_duplicate` (first = the older supplier, second = the new one). It refuses nothing (vendors.md section 7:
 * the same IBAN may belong to two suppliers). Answers the ids of the duplicates written.
 */
export async function noteDuplicates(db: pg.PoolClient, s: { organisationId: string; id: string; name: string; domains: string[]; ibans: string[] }): Promise<string[]> {
  const matches = await lookAlikes(db, s.organisationId, { id: s.id, nameKey: nameKey(s.name), domains: s.domains, ibans: s.ibans });
  const ids: string[] = [];
  for (const m of matches) {
    const id = newV2Id("sdu");
    const confidence = Math.max(...m.reasons.map((r) => CONFIDENCE[r] ?? 50));
    await insertDuplicate(db, { id, organisationId: s.organisationId, firstSupplierId: m.id, secondSupplierId: s.id, reasons: m.reasons, confidence, state: "open" });
    ids.push(id);
  }
  return ids;
}
