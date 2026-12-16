import { confirmedPair, doc, mv, surePair, uncertainPair } from "../build.js";
import type { SeedRecords } from "../kit.js";
import { at, openItem, read } from "../kit.js";
import { AURORE, AURORE_IBAN, CAMILLE, IBAN } from "./group.js";

/**
 * Centre Aurore's open work on 17 Nov 2026, as Camille's To do draws it (contracts/examples/getTodo.camille.json):
 * 3 payments without a document (Garage Nordique, Cabinet Alpha, Studio Quartz), Lumiere Print paid twice,
 * Hendrickx Print to confirm. Plus a double payment already decided (no To do row) and a photo Camille matched.
 * Chase fields reproduce the drawn numbers through domain-chase's rules (hand-over = openedOn + 14 days):
 * Garage Nordique 3 days left (opened 6 Nov), Cabinet Alpha 9 (opened 12 Nov), Studio Quartz 13 (opened 16 Nov).
 * bankId FAKE-000n = the fake bank's own movement (fake-feed.ts), so a bank read on the seed adds no copy.
 */
const base = { entityId: AURORE, accountIban: AURORE_IBAN };

export function auroreOpenRecords(): Partial<SeedRecords> {
  const gn = { ...openItem("oi_gn20261017", AURORE, "mv_gn20261017", "2026-11-06"), state: "late" as const, askedDate: "2026-10-17", remindersSent: 3, lastRemindedOn: "2026-11-16" };
  const ca = { ...openItem("oi_ca20261029", AURORE, "mv_ca20261029", "2026-11-12"), state: "late" as const, askedDate: "2026-11-12", remindersSent: 1, lastRemindedOn: "2026-11-17" };
  const bl = { ...openItem("oi_bl20261104", AURORE, "mv_bl20261104", "2026-11-04"), state: "closed" as const, closedAt: at("2026-11-06", "10:31"), closedBy: "match" as const };
  return {
    movements: [
      mv({ ...base, id: "mv_gn20261017", bankId: "FAKE-0001", date: "2026-10-17", cents: 173140, counterparty: "Garage Nordique", counterpartyIban: IBAN.garageNordique, freeText: "GN-0937", reference: "GN-0937" }),
      mv({ ...base, id: "mv_ca20261029", date: "2026-10-29", time: "10:05", cents: 81743, counterparty: "Cabinet Alpha Expertise Comptable SPRL", counterpartyIban: IBAN.cabinetAlpha, freeText: "Honoraires octobre" }),
      mv({ ...base, id: "mv_sq20261116", date: "2026-11-16", time: "11:20", cents: 66751, counterparty: "Studio Quartz Architecture & Intérieur", counterpartyIban: IBAN.studioQuartz }),
      mv({ ...base, id: "mv_hp20261102", date: "2026-11-02", time: "08:47", cents: 97532, counterparty: "Hendrickx Print", counterpartyIban: IBAN.hendrickx }),
      mv({ ...base, id: "mv_lp20261110", bankId: "FAKE-0003", date: "2026-11-10", time: "09:14", cents: 188101, counterparty: "Lumiere Print BV", counterpartyIban: IBAN.lumierePrint, freeText: "LP-4471" }),
      mv({ ...base, id: "mv_lp20261112", bankId: "FAKE-0004", date: "2026-11-12", time: "16:40", cents: 188101, counterparty: "Lumiere Print BV", counterpartyIban: IBAN.lumierePrint, freeText: "LP-4471" }),
      mv({ ...base, id: "mv_bl20261104", bankId: "FAKE-0002", date: "2026-11-04", cents: 21460, counterparty: "Brasserie Lumen & Fils Distribution SRL", counterpartyIban: IBAN.brasserie }),
      mv({ ...base, id: "mv_nh20261105", date: "2026-11-05", time: "10:02", cents: 41230, counterparty: "TEST Nettoyage Horizon SRL", counterpartyIban: "BE00 0000 0000 0412", structuredReference: "300511024477" }),
      mv({ ...base, id: "mv_nh20261106", date: "2026-11-06", time: "10:03", cents: 41230, counterparty: "TEST Nettoyage Horizon SRL", counterpartyIban: "BE00 0000 0000 0412", structuredReference: "300511024477" }),
    ],
    documents: [
      doc({ id: "doc_lp4471aur", entityId: AURORE, source: "mailbox", fileName: "LP-4471.pdf", createdAt: at("2026-11-05", "14:12"), read: read({ supplier: "Lumiere Print BV", total: 188101, date: "2026-11-05", invoiceNumber: "LP-4471", iban: IBAN.lumierePrint, vat: 32645 }) }),
      doc({ id: "doc_hp311aur", entityId: AURORE, source: "mailbox", fileName: "HP-2026-311.pdf", createdAt: at("2026-10-30", "16:20"), read: read({ supplier: "Hendrickx Print SRL", total: 97532, date: "2026-10-30", invoiceNumber: "HP-2026-311", vat: 16927 }) }),
      doc({ id: "doc_bl5512aur", entityId: AURORE, source: "photo", fileName: "photo-bl-5512.png", createdBy: CAMILLE, createdAt: at("2026-11-06", "10:30"), read: read({ supplier: "Brasserie Lumen & Fils", total: 21460, date: "2026-11-03", invoiceNumber: "BL-5512" }) }),
      doc({ id: "doc_nh1102aur", entityId: AURORE, source: "mailbox", fileName: "NH-2026-1102.pdf", createdAt: at("2026-11-02", "07:55"), read: read({ supplier: "TEST Nettoyage Horizon SRL", total: 41230, date: "2026-11-02", invoiceNumber: "NH-2026-1102", reference: "+++300/5110/24477+++", iban: "BE00 0000 0000 0412" }) }),
    ],
    pairs: [
      surePair("pair_lp20261110", "mv_lp20261110", "doc_lp4471aur", "invoice number in the free text and equal amount", "2026-11-10"),
      uncertainPair("pair_hp20261102", "mv_hp20261102", "doc_hp311aur", "equal amount and similar supplier name only", "2026-11-02"),
      confirmedPair("pair_bl20261104", "mv_bl20261104", "doc_bl5512aur", CAMILLE, at("2026-11-06", "10:31")),
      surePair("pair_nh20261105", "mv_nh20261105", "doc_nh1102aur", "equal structured reference and equal amount", "2026-11-05"),
    ],
    openItems: [gn, ca, openItem("oi_sq20261116", AURORE, "mv_sq20261116", "2026-11-16"), openItem("oi_hp20261102", AURORE, "mv_hp20261102", "2026-11-13"), bl],
    requests: [
      { id: "req_gn20261017", openItemId: "oi_gn20261017", supplierEmail: "invoices@garagenordique.test", fromMailbox: "aurore@centres-example.test", subject: "Invoice for our payment of €1,731.40", body: "Hello,\n\nOn 17 October we paid you €1,731.40 with the reference GN-0937. We have not received the invoice for this payment yet.\n\nCould you send it to this address?\n\nKind regards,\nCamille Lefèvre\nCentre Aurore", attachmentFileKey: "ent_aurore01/req_gn20261017/expected-document.pdf", sentBy: CAMILLE, sentAt: at("2026-10-17", "14:05") },
      { id: "req_ca20261112", openItemId: "oi_ca20261029", supplierEmail: "factures@cabinet-alpha.example", fromMailbox: "aurore@centres-example.test", subject: "Invoice for our payment of €817.43", body: "Hello,\n\nOn 29 October we paid you €817.43. We have not received the invoice for this payment yet.\n\nCould you send it to this address?\n\nKind regards,\nCamille Lefèvre\nCentre Aurore", attachmentFileKey: "ent_aurore01/req_ca20261112/expected-document.pdf", sentBy: CAMILLE, sentAt: at("2026-11-12", "15:10") },
    ],
    duplicates: [
      { id: "dup_lp20261112", entityId: AURORE, firstMovementId: "mv_lp20261110", secondMovementId: "mv_lp20261112", sharedFields: ["supplier", "amount", "reference"], verdict: null, refundToAsk: false, decidedBy: null, decidedAt: null },
      { id: "dup_nh20261106", entityId: AURORE, firstMovementId: "mv_nh20261105", secondMovementId: "mv_nh20261106", sharedFields: ["supplier", "amount", "reference", "iban"], verdict: "double_payment", refundToAsk: true, decidedBy: CAMILLE, decidedAt: at("2026-11-07", "11:00") },
    ],
  };
}
