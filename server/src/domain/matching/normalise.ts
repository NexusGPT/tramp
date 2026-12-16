/** Rule a, normalise: ported unchanged from prototype/matching/match.js lines 13 to 41. */
import { MATCHING as K } from "./constants.js";
import type { MatchDocument, MatchMovement, TransactionCode } from "./types.js";

export const digits = (s: string | null): string => String(s ?? "").replace(/\D/g, "");
export const iban = (s: string | null): string => String(s ?? "").replace(/\s/g, "").toUpperCase();

function nameWords(s: string | null): string[] {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !K.COMPANY_SUFFIXES.includes(w));
}

export function similar(a: string | null, b: string | null): boolean {
  const x = new Set(nameWords(a));
  const y = new Set(nameWords(b));
  if (!x.size || !y.size) return false;
  let common = 0;
  x.forEach((w) => {
    if (y.has(w)) common++;
  });
  return common / (x.size + y.size - common) >= K.NAME_SIMILARITY_MIN;
}

/** Calendar days from `from` to `to`, both YYYY-MM-DD, read as UTC midnights. */
export const days = (from: string, to: string): number =>
  Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / K.MS_PER_DAY);

export const inWindow = (pay: string, docDate: string): boolean => {
  const d = days(docDate, pay);
  return d >= -K.WINDOW_DAYS_BEFORE && d <= K.WINDOW_DAYS_AFTER;
};

/** True when `number` appears in `text` as a whole word (case-insensitive). */
export function textHas(text: string | null, number: string | null): boolean {
  const t = String(text ?? "").toLowerCase();
  const n = String(number ?? "").toLowerCase();
  if (!n) return false;
  return new RegExp("(^|[^a-z0-9])" + n.replace(/[^a-z0-9]/g, "\\$&") + "($|[^a-z0-9])").test(t);
}

export type NormMovement = {
  id: string;
  entityId: string;
  /** Signed: negative = money left the account (the prototype's sign convention). */
  cents: number;
  date: string;
  iban: string;
  ref: string;
  name: string;
  text: string;
  transactionCode: TransactionCode | null;
};

export type NormDocument = {
  id: string;
  entityId: string;
  cents: number;
  date: string;
  iban: string;
  ref: string;
  name: string | null;
  number: string | null;
};

export function normaliseMovement(m: MatchMovement): NormMovement {
  return {
    id: m.id,
    entityId: m.entityId,
    cents: m.direction === "in" ? m.amountCents : -m.amountCents,
    date: m.date,
    iban: iban(m.counterpartyIban),
    ref: digits(m.structuredReference),
    name: m.counterpartyName,
    text: m.freeText ?? "",
    transactionCode: m.transactionCode,
  };
}

export function normaliseDocument(d: MatchDocument): NormDocument {
  return {
    id: d.id,
    entityId: d.entityId,
    cents: d.totalCents,
    date: d.date,
    iban: iban(d.supplierIban),
    ref: digits(d.structuredReference),
    name: d.supplierName,
    number: d.number,
  };
}
