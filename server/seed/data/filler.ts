import type { OpenItem, Supplier } from "@tramp/contracts";
import { confirmedPair, doc, mv, surePair } from "../build.js";
import type { SeedRecords } from "../kit.js";
import { addDays, at, openItem, read, structured } from "../kit.js";
import { ORG } from "./group.js";

/**
 * Generated, already matched payments: they make "60 of 64" (and Lumen's 58 of 60, Cobalt's 68 of 69) true without
 * adding a To do row. Every name is prefixed TEST and every IBAN carries the check digits 00, which no real IBAN
 * has (mod-97 always fails). Three kinds, by index: most are paired by tramp from a mailbox invoice (sure, equal
 * structured reference); every 9th was photographed and matched by the centre's member (confirmed pair, open item
 * closed by the match); every 17th is a bank fee (open item closed by tramp's bank-fee reason).
 */
const NAMES = ["Fournitures Alba", "Imprimerie Brel", "Nettoyage Ciel", "Traiteur Dune", "Electricite Faro", "Plomberie Gaia",
  "Jardins Iris", "Transports Jade", "Informatique Kilo", "Securite Lune", "Mobilier Nova", "Fleurs Opale"];

/** The ISO 20022 bank-transaction code the seed's bank fees carry (Payments / Miscellaneous debit / Charges). */
export const BANK_FEE_CODE = "PMNT-MDOP-CHRG";

const pad = (n: number, w = 2): string => String(n).padStart(w, "0");
const testIban = (n: number): string => `BE00 0000 0001 ${pad(n, 4)}`;

export function testSuppliers(): Supplier[] {
  return NAMES.map((name, i) => {
    const slug = name.toLowerCase().replace(/[^a-z]+/g, "-");
    return { id: `sup_test${pad(i + 1)}`, organisationId: ORG, name: `TEST ${name}`, email: `factures@${slug}.example`, emailDomains: [`${slug}.example`], knownIbans: [testIban(i + 1)] };
  });
}

export interface FillerPlan {
  /** Three letters for ids ('aur'), and three digits that open each structured reference ('101'). */
  code: string;
  refCode: string;
  entityId: string;
  accountIban: string;
  /** The member who photographs and matches. */
  memberId: string;
  month: "2026-10" | "2026-11";
  count: number;
  /** Added to every amount, so two centres never share one. */
  amountOffset: number;
}

const dayOf = (plan: FillerPlan, i: number): string =>
  plan.month === "2026-11" ? `2026-11-${pad(1 + (i % 17))}` : `2026-10-${pad(1 + ((i * 3) % 31))}`;

export function fillerRecords(plan: FillerPlan): Partial<SeedRecords> {
  const out: Required<Pick<SeedRecords, "movements" | "documents" | "pairs" | "openItems">> = { movements: [], documents: [], pairs: [], openItems: [] };
  const tag = `${plan.code}${plan.month.replace("-", "")}f`;
  for (let i = 0; i < plan.count; i += 1) {
    const id = `${tag}${pad(i, 3)}`;
    const date = dayOf(plan, i);
    const time = `${pad(8 + (i % 9))}:${pad((i * 7) % 60)}`;
    const base = { id: `mv_${id}`, entityId: plan.entityId, accountIban: plan.accountIban, date, time };
    if (i % 17 === 8) {
      out.movements.push(mv({ ...base, cents: 735 + i, counterparty: "TEST Frais bancaires", bankTransactionCode: BANK_FEE_CODE, freeText: "Frais de tenue de compte" }));
      const setAt = at(date, "06:00");
      const fee: OpenItem = { ...openItem(`oi_${id}`, plan.entityId, `mv_${id}`, date), state: "closed", closedAt: setAt, closedBy: "reason",
        reason: { code: "bank_fee", note: null, setBy: null, setAt, decision: null, decidedBy: null, decidedAt: null } };
      out.openItems.push(fee);
      continue;
    }
    const s = testSuppliers()[i % NAMES.length]!;
    const cents = 2350 + i * 3517 + plan.amountOffset;
    const iban = s.knownIbans[0]!;
    if (i % 9 === 4) {
      const number = `TCK-${plan.code.toUpperCase()}-${pad(i, 3)}`;
      const when = at(addDays(date, 1), "12:00");
      out.movements.push(mv({ ...base, cents, counterparty: s.name, counterpartyIban: iban }));
      out.documents.push(doc({ id: `doc_${id}`, entityId: plan.entityId, source: "photo", fileName: `photo-${number.toLowerCase()}.png`, createdBy: plan.memberId, createdAt: when, read: read({ supplier: s.name, total: cents, date: addDays(date, -1), invoiceNumber: number }) }));
      out.pairs.push(confirmedPair(`pair_${id}`, `mv_${id}`, `doc_${id}`, plan.memberId, when));
      out.openItems.push({ ...openItem(`oi_${id}`, plan.entityId, `mv_${id}`, date), state: "closed", closedAt: when, closedBy: "match" });
      continue;
    }
    const digits = `${plan.refCode}${plan.month.slice(2, 4)}${plan.month.slice(5)}${pad(i, 5)}`;
    const docDate = addDays(date, -4);
    out.movements.push(mv({ ...base, cents, counterparty: s.name, counterpartyIban: iban, structuredReference: digits }));
    out.documents.push(doc({ id: `doc_${id}`, entityId: plan.entityId, source: "mailbox", fileName: `invoice-${id}.pdf`, createdAt: at(docDate, "07:30"), read: read({ supplier: s.name, total: cents, date: docDate, invoiceNumber: `T-${id.toUpperCase()}`, reference: structured(digits), iban }) }));
    out.pairs.push(surePair(`pair_${id}`, `mv_${id}`, `doc_${id}`, "equal structured reference and equal amount", date));
  }
  return out;
}
