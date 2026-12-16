import type { Bill } from "@tramp/contracts";
import { confirmedPair, doc, mv, surePair } from "../../build.js";
import type { SeedRecords } from "../../kit.js";
import { at, emptyRecords, eur, mergeInto, read } from "../../kit.js";
import { money, type V2Records } from "../../v2/kit.js";
import { fillerRecords, testSuppliers } from "../filler.js";
import { AURORE, AURORE_IBAN, CAMILLE, LUMEN, LUMEN_IBAN, MARC, ORG } from "../group.js";
import { BILL, P, SUP, V2ID } from "./ids.js";
import { part, type StepPart } from "./step-part.js";

/**
 * The books journeys' starts (steps.ts explains the rule): CLOSE-1's October, SYNC-2's 41 ready items and PUR-2's
 * purchase order with Hygiena Pro's bill. Every generated name is prefixed TEST and every IBAN fails mod-97.
 */
const base = { organisationId: ORG };

/** CLOSE-1: Aurore's October at 58 outgoing payments, 57 matched or explained; Garage Nordique is the 1 left
 * (docs/JOURNEYS.md CLOSE-1 trigger, and CLOSE-1.4 "58 of 58" after Camille matches it), so Cabinet Alpha's
 * payment is matched here by Camille's photo of 14 Nov. */
export function close1(): StepPart {
  const extra = fillerRecords({ code: "acl", refCode: "404", entityId: AURORE, accountIban: AURORE_IBAN, memberId: CAMILLE, month: "2026-10", count: 43, amountOffset: 700000 });
  const when = at("2026-11-14", "10:00");
  const photo = doc({ id: "doc_ca20261029c", entityId: AURORE, source: "photo", fileName: "photo-ca-2026-1029.png", createdBy: CAMILLE, createdAt: when,
    read: read({ supplier: "Cabinet Alpha Expertise Comptable SPRL", total: 81743, date: "2026-10-28", invoiceNumber: "CA-2026-1029" }) });
  const v1 = mergeInto(mergeInto(emptyRecords(), extra), { documents: [photo], pairs: [confirmedPair("pair_ca20261029c", "mv_ca20261029", "doc_ca20261029c", CAMILLE, when)] });
  return part(v1, {}, [{ sql: "UPDATE open_item SET state = 'closed', closed_at = $2, closed_by = 'match' WHERE id = $1", params: ["oi_ca20261029", when] }]);
}

/** SYNC-2: Lumen October payments, matched and coded ready, so the Ready tab holds 41 items in all. */
export function sync2(baseReady: number): StepPart {
  const v1: Pick<SeedRecords, "movements" | "documents" | "pairs"> = { movements: [], documents: [], pairs: [] };
  const coding: V2Records[string] = [];
  const coding_value: V2Records[string] = [];
  const readyAt = at("2026-11-16", "15:00");
  for (let k = 1; k <= 41 - baseReady; k += 1) {
    const key = `sync2x${String(k).padStart(3, "0")}`;
    const s = testSuppliers()[k % 12]!;
    const date = `2026-10-${String(2 + (k % 27)).padStart(2, "0")}`;
    const cents = 4100 + k * 1371;
    v1.movements.push(mv({ entityId: LUMEN, accountIban: LUMEN_IBAN, id: `mv_${key}`, date, time: "10:30", cents, counterparty: s.name, counterpartyIban: s.knownIbans[0]! }));
    v1.documents.push(doc({ id: `doc_${key}`, entityId: LUMEN, source: "mailbox", fileName: `invoice-${key}.pdf`, createdAt: at(date, "07:00"), read: read({ supplier: s.name, total: cents, date, invoiceNumber: `T-${key.toUpperCase()}` }) }));
    v1.pairs.push(surePair(`pair_${key}`, `mv_${key}`, `doc_${key}`, "invoice total equals the payment and same supplier", date));
    coding.push({ ...base, id: `cod_${key}`, entityId: LUMEN, subjectType: "movement", subjectId: `mv_${key}`, state: "ready", source: "ai", confidence: 90, accountingDate: date,
      readyByKind: "person", readyBy: MARC, readyAt, syncedAt: null, syncedHow: null, syncRef: null, vatPaid: null, vatRecoverable: null, recoverableShare: null, taxCategory: null, version: 1 });
    coding_value.push({ ...base, id: `cv_${key}`, codingId: `cod_${key}`, fieldId: V2ID.ledgerField, optionId: "afo_led6130", text: null, flag: null, date: null,
      source: "ai", confidence: 90, reason: "same supplier as earlier payments", readFrom: null, ruleId: null, setBy: MARC, setAt: readyAt, aiOptionId: null, proposalId: null, outsideFilter: false });
  }
  return part(v1, { coding, coding_value });
}

/** PUR-2: purchase order LUM-PO-0007 (40 boxes of gloves at €18.50, sent 3 Nov) and Hygiena Pro's bill quoting it. */
export function pur2(): StepPart {
  const bill: Bill = {
    id: BILL.hygiena, entityId: LUMEN, supplierId: SUP.hygiena, number: "HP-2026-1117", total: eur(89540), vat: eur(15540),
    issuedOn: "2026-11-16", dueOn: "2026-12-16", iban: "BE00 0000 0000 8954", reference: "LUM-PO-0007",
    fileKey: `${LUMEN}/${BILL.hygiena}/HP-2026-1117.pdf`, source: "mailbox", stage: "to_check", createdBy: null, createdAt: at("2026-11-17", "08:10"),
  };
  return part(
    { suppliers: [{ id: SUP.hygiena, organisationId: ORG, name: "Hygiena Pro SRL", email: "factures@hygiena.example", emailDomains: ["hygiena.example"], knownIbans: ["BE00 0000 0000 8954"] }], bills: [bill] },
    {
      purchase_order: [{
        ...base, id: V2ID.poLumen7, number: "LUM-PO-0007", entityId: LUMEN, supplierId: SUP.hygiena, requestId: null, ownerId: P.julie, name: "Gloves for Lumen", memo: null,
        currency: "EUR", amount: money(74000), state: "open", receiptState: "not_received", source: "tramp", externalId: null, accountingId: null, revision: 1,
        paymentTermsDays: 30, promiseDate: "2026-11-17", spendStart: null, spendEnd: null, billTo: null, shipTo: null, threeWayMatch: true, blanket: false, blanketId: null,
        noAutoClose: false, sentAt: at("2026-11-03", "10:00"), sentBy: MARC, closedAt: null, archivedAt: null, custom: null,
      }],
      purchase_order_line: [{
        ...base, id: V2ID.poLumen7Line, poId: V2ID.poLumen7, position: 1, description: "Nitrile gloves, box of 100", quantityMilli: 40000, unitPrice: money(1850), amount: money(74000),
        isGoods: true, startDate: null, endDate: null, accrualCadence: null, savingKind: null, saving: null,
      }],
    },
  );
}
