import type { Approval, Bill } from "@tramp/contracts";
import { doc, mv, uncertainPair } from "../build.js";
import type { SeedRecords } from "../kit.js";
import { at, eur, openItem, read } from "../kit.js";
import { COBALT, COBALT_IBAN, LUMEN, LUMEN_IBAN, MARC, SOFIA, YANN } from "./group.js";

/**
 * Centres Lumen and Cobalt as Marc's Group draws them (contracts/examples/getGroup.marc.json):
 * Lumen 3 items €2,140.00, none late, oldest paid 3 Nov, 58 of 60 November payments matched;
 * Cobalt 2 items €860.00, oldest paid 9 Nov, 68 of 69 matched. Each has two payments without a document in
 * November (Cobalt one) and one October payment with a document to confirm (a pair row: counted in Waiting,
 * not in November's matched share, not in "oldest paid"). The drawn screens name none of these: TEST names.
 * Each centre also has one approved bill to pay (no To do row), so a scope test finds a bill of each centre.
 */
const lumen = { entityId: LUMEN, accountIban: LUMEN_IBAN };
const cobalt = { entityId: COBALT, accountIban: COBALT_IBAN };
const PAIR_RULE = "equal amount and similar supplier name only";

function bill(o: Omit<Bill, "fileKey" | "source" | "createdBy" | "total" | "vat" | "issuedOn" | "createdAt"> & { cents: number; issuedOn: string }): Bill {
  const { cents, ...rest } = o;
  return { ...rest, total: eur(cents), vat: null, fileKey: `${o.entityId}/${o.id}/${o.number}.pdf`, source: "mailbox", createdBy: null, createdAt: at(o.issuedOn, "08:00") };
}

const approval = (id: string, billId: string, personId: string, step: 1 | 2, when: string): Approval => ({
  id, billId, personId, step, verdict: "approved", reason: null, warningsShown: [], at: when, reset: false,
});

export function centresRecords(): Partial<SeedRecords> {
  return {
    movements: [
      mv({ ...lumen, id: "mv_lu20261103", date: "2026-11-03", time: "14:22", cents: 74250, counterparty: "TEST Traiteur Dune", counterpartyIban: "BE00 0000 0001 0004" }),
      mv({ ...lumen, id: "mv_lu20261112", date: "2026-11-12", time: "09:51", cents: 61500, counterparty: "TEST Jardins Iris", counterpartyIban: "BE00 0000 0001 0007" }),
      mv({ ...lumen, id: "mv_lu20261028", date: "2026-10-28", time: "11:03", cents: 78250, counterparty: "TEST Imprimerie Brel", counterpartyIban: "BE00 0000 0001 0002" }),
      mv({ ...cobalt, id: "mv_co20261109", date: "2026-11-09", time: "15:37", cents: 51240, counterparty: "TEST Securite Lune", counterpartyIban: "BE00 0000 0001 0010" }),
      mv({ ...cobalt, id: "mv_co20261030", date: "2026-10-30", time: "10:12", cents: 34760, counterparty: "TEST Mobilier Nova", counterpartyIban: "BE00 0000 0001 0011" }),
    ],
    documents: [
      doc({ id: "doc_lubrel77", entityId: LUMEN, source: "mailbox", fileName: "IB-2026-77.pdf", createdAt: at("2026-10-26", "08:10"), read: read({ supplier: "TEST Imprimerie Brel SRL", total: 78250, date: "2026-10-26", invoiceNumber: "IB-2026-77" }) }),
      doc({ id: "doc_conova31", entityId: COBALT, source: "mailbox", fileName: "MN-31.pdf", createdAt: at("2026-10-27", "08:10"), read: read({ supplier: "TEST Mobilier Nova BV", total: 34760, date: "2026-10-27", invoiceNumber: "MN-31" }) }),
    ],
    pairs: [
      uncertainPair("pair_lu20261028", "mv_lu20261028", "doc_lubrel77", PAIR_RULE, "2026-10-28"),
      uncertainPair("pair_co20261030", "mv_co20261030", "doc_conova31", PAIR_RULE, "2026-10-30"),
    ],
    openItems: [
      openItem("oi_lu20261103", LUMEN, "mv_lu20261103", "2026-11-13"),
      openItem("oi_lu20261112", LUMEN, "mv_lu20261112", "2026-11-13"),
      openItem("oi_lu20261028", LUMEN, "mv_lu20261028", "2026-11-13"),
      openItem("oi_co20261109", COBALT, "mv_co20261109", "2026-11-13"),
      openItem("oi_co20261030", COBALT, "mv_co20261030", "2026-11-13"),
    ],
    bills: [
      bill({ id: "bill_lu2026001", entityId: LUMEN, supplierId: "sup_test09", number: "IK-2026-412", cents: 125000, issuedOn: "2026-11-05", dueOn: "2026-12-05", iban: "BE00 0000 0001 0009", reference: null, stage: "to_pay" }),
      bill({ id: "bill_co2026001", entityId: COBALT, supplierId: "sup_test12", number: "FO-1187", cents: 42000, issuedOn: "2026-11-10", dueOn: "2026-12-10", iban: "BE00 0000 0001 0012", reference: null, stage: "to_pay" }),
    ],
    approvals: [
      approval("apr_lu20260011", "bill_lu2026001", SOFIA, 1, at("2026-11-14", "10:20")),
      approval("apr_lu20260012", "bill_lu2026001", MARC, 2, at("2026-11-15", "16:05")),
      approval("apr_co20260011", "bill_co2026001", YANN, 1, at("2026-11-16", "14:45")),
    ],
  };
}
