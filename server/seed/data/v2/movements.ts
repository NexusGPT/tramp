import { confirmedPair, doc, mv } from "../../build.js";
import type { SeedRecords } from "../../kit.js";
import { addDays, at, read, structured } from "../../kit.js";
import { AURORE, AURORE_IBAN, CAMILLE } from "../group.js";

/**
 * The bank movements version 2 adds to version 1's stores in the BASE seed: Aurore's payroll history, which the
 * cash forecast reads as a monthly repeat (cash-forecast.md 10), each matched by Camille to its payroll statement.
 * The pair is confirmed: three equal amounts in a row leave the matching rules uncertain, so a person decides.
 * They fall in August to October, so no signed version 1 number moves (Camille's To do 6 items, €7,706.13;
 * November's 60 of 64). Every other movement a
 * version 2 journey needs is loaded at that journey's start by `seed/v2/step.ts` (steps.ts, steps-books.ts).
 */
const SD_WORX = ["2026-08-25", "2026-09-25", "2026-10-26"] as const;
const SD_WORX_IBAN = "BE00 0000 0001 2800";

export function v2Movements(): Partial<SeedRecords> {
  const rows = SD_WORX.map((date, i) => {
    const key = `sdworx${i + 1}0000`;
    const digits = `505${date.slice(2, 4)}${date.slice(5, 7)}0000${i + 1}`;
    const docDate = addDays(date, -4);
    return {
      movement: mv({ entityId: AURORE, accountIban: AURORE_IBAN, id: `mv_${key}`, date, time: "07:00", cents: 1280000, counterparty: "SD Worx", counterpartyIban: SD_WORX_IBAN, structuredReference: digits }),
      document: doc({ id: `doc_${key}`, entityId: AURORE, source: "mailbox", fileName: `sdworx-payroll-${date.slice(0, 7)}.pdf`, createdAt: at(docDate, "05:00"),
        read: read({ supplier: "SD Worx", total: 1280000, date: docDate, invoiceNumber: `SDW-${date.slice(0, 7)}`, reference: structured(digits), iban: SD_WORX_IBAN }) }),
      pair: confirmedPair(`pair_${key}`, `mv_${key}`, `doc_${key}`, CAMILLE, at(date, "11:00")),
    };
  });
  return { movements: rows.map((r) => r.movement), documents: rows.map((r) => r.document), pairs: rows.map((r) => r.pair) };
}
