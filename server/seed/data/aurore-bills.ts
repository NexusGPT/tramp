import type { Approval, Bill } from "@tramp/contracts";
import { doc, mv, surePair } from "../build.js";
import type { SeedRecords } from "../kit.js";
import { at, eur, read } from "../kit.js";
import { AURORE, AURORE_IBAN, CAMILLE, IBAN, MARC } from "./group.js";

/**
 * Centre Aurore's bills (contracts/examples/listBills.aurore-december.json, getBill.*): Delvaux at step 1 of 2 with
 * a new bank account (journey 3), Elec Benelux and Brasserie Lumen approved and ready to pay, Papeterie Ouest paid.
 * The earlier Delvaux and Elec Benelux payments in October make "last paid account" true on the Bill screen.
 * Papeterie Ouest is re-dated: the drawn "paid 25 Nov" lies after 17 Nov, so it is paid on 13 Nov here.
 */
const base = { entityId: AURORE, accountIban: AURORE_IBAN };
const REF = { delvaux: "118202611845", elec: "090112233417", brasserie: "880200011429", papeterie: "118026118009" };

function bill(o: Omit<Bill, "entityId" | "fileKey" | "source" | "createdBy" | "total" | "vat"> & { cents: number; vatCents: number }): Bill {
  const { cents, vatCents, ...rest } = o;
  return { ...rest, entityId: AURORE, total: eur(cents), vat: eur(vatCents), fileKey: `${AURORE}/${o.id}/${o.number}.pdf`, source: "mailbox", createdBy: null };
}

function approval(id: string, billId: string, personId: string, step: 1 | 2, when: string): Approval {
  return { id, billId, personId, step, verdict: "approved", reason: null, warningsShown: [], at: when, reset: false };
}

const printed = (digits: string): string => `+++${digits.slice(0, 3)}/${digits.slice(3, 7)}/${digits.slice(7)}+++`;

export function auroreBillRecords(): Partial<SeedRecords> {
  return {
    movements: [
      mv({ ...base, id: "mv_dt20261008", date: "2026-10-08", time: "09:30", cents: 121200, counterparty: "Delvaux Transport & Logistique BVBA", counterpartyIban: IBAN.delvauxOld, structuredReference: "097202609711" }),
      mv({ ...base, id: "mv_eb20261016", date: "2026-10-16", time: "08:15", cents: 98744, counterparty: "Elec Benelux Energie NV", counterpartyIban: IBAN.elecBenelux, structuredReference: "090100133315" }),
      mv({ ...base, id: "mv_po20261113", date: "2026-11-13", time: "10:40", cents: 38800, counterparty: "Papeterie Ouest", counterpartyIban: IBAN.papeterie, structuredReference: REF.papeterie }),
    ],
    documents: [
      doc({ id: "doc_dt097aur", entityId: AURORE, source: "mailbox", fileName: "DT-2026-097.pdf", createdAt: at("2026-10-02", "11:00"), read: read({ supplier: "Delvaux Transport & Logistique BVBA", total: 121200, date: "2026-10-02", invoiceNumber: "DT-2026-097", reference: printed("097202609711"), iban: IBAN.delvauxOld }) }),
      doc({ id: "doc_eb5102aur", entityId: AURORE, source: "mailbox", fileName: "EB-5102.pdf", createdAt: at("2026-10-10", "07:40"), read: read({ supplier: "Elec Benelux Energie NV", total: 98744, date: "2026-10-10", invoiceNumber: "EB-5102", reference: printed("090100133315"), iban: IBAN.elecBenelux }) }),
      doc({ id: "doc_po118aur", entityId: AURORE, source: "mailbox", fileName: "PO-118.pdf", createdAt: at("2026-11-08", "12:00"), read: read({ supplier: "Papeterie Ouest", total: 38800, date: "2026-11-08", invoiceNumber: "PO-118", reference: printed(REF.papeterie), iban: IBAN.papeterie }) }),
    ],
    pairs: [
      surePair("pair_dt20261008", "mv_dt20261008", "doc_dt097aur", "equal structured reference and equal amount", "2026-10-08"),
      surePair("pair_eb20261016", "mv_eb20261016", "doc_eb5102aur", "equal structured reference and equal amount", "2026-10-16"),
      surePair("pair_po20261113", "mv_po20261113", "doc_po118aur", "equal structured reference and equal amount", "2026-11-13"),
    ],
    bills: [
      bill({ id: "bill_dt2026118", supplierId: "sup_delvaux01", number: "DT-2026-118", cents: 163346, vatCents: 28349, issuedOn: "2026-11-12", dueOn: "2026-12-12", iban: IBAN.delvauxNew, reference: printed(REF.delvaux), stage: "to_approve", createdAt: at("2026-11-12", "08:40") }),
      bill({ id: "bill_eb5521000", supplierId: "sup_elecbenel", number: "EB-5521", cents: 109218, vatCents: 18955, issuedOn: "2026-11-15", dueOn: "2026-12-15", iban: IBAN.elecBenelux, reference: printed(REF.elec), stage: "to_pay", createdAt: at("2026-11-15", "07:20") }),
      bill({ id: "bill_bl8802000", supplierId: "sup_brasslum1", number: "BL-8802", cents: 249326, vatCents: 43271, issuedOn: "2026-11-14", dueOn: "2026-12-20", iban: IBAN.brasserie, reference: printed(REF.brasserie), stage: "to_pay", createdAt: at("2026-11-14", "13:05") }),
      bill({ id: "bill_po1180000", supplierId: "sup_papouest1", number: "PO-118", cents: 38800, vatCents: 6734, issuedOn: "2026-11-08", dueOn: "2026-11-28", iban: IBAN.papeterie, reference: printed(REF.papeterie), stage: "paid", createdAt: at("2026-11-08", "12:00") }),
    ],
    approvals: [
      approval("apr_eb5521001", "bill_eb5521000", CAMILLE, 1, at("2026-11-16", "10:02")),
      approval("apr_eb5521002", "bill_eb5521000", MARC, 2, at("2026-11-16", "17:31")),
      approval("apr_bl8802001", "bill_bl8802000", CAMILLE, 1, at("2026-11-15", "11:00")),
      approval("apr_bl8802002", "bill_bl8802000", MARC, 2, at("2026-11-16", "09:40")),
      approval("apr_po1180001", "bill_po1180000", CAMILLE, 1, at("2026-11-09", "09:30")),
    ],
    paymentOrders: [
      { id: "po_po1180000", billId: "bill_po1180000", fromIban: AURORE_IBAN, toIban: IBAN.papeterie, reference: printed(REF.papeterie), amount: eur(38800), state: "seen_on_bank", bankLink: "https://bank.example/approve/po_po1180000", movementId: "mv_po20261113", createdBy: CAMILLE, createdAt: at("2026-11-09", "09:35") },
    ],
  };
}
