import { amountCents } from "./amount-text.js";
import { compactIban, ibanValid, structuredDigits, structuredRefValid } from "./checksums.js";

/**
 * The service's re-check of the details the phone found on a paper (mobile-app.md 5.1: "The service re-checks
 * each detail against the payment and each checksum before it uses one; a detail that fails is dropped and
 * logged"). The phone's boxes are a claim: only a detail that holds against the payment searched counts.
 */
export type DetailName = "amount" | "supplier" | "date" | "reference" | "iban";
export interface Place { x: number; y: number; width: number; height: number }
export interface FoundDetail { detail: DetailName; value: string; place: Place; via: "text" | "qr_code"; checksumOk?: boolean }
/** The payment searched: what tramp already knows of it (a card receipt has no reference: null). */
export interface PaymentFacts { amountCents: number; supplierName: string | null; date: string; reference: string | null; iban: string | null }
export interface DateWindow { daysBefore: number; daysAfter: number }
/** CAMERA_DATE_WINDOW_DAYS (mobile-app.md section 7): 5 days before the bank's date, 1 after. */
export const CAMERA_DATE_WINDOW: DateWindow = { daysBefore: 5, daysAfter: 1 };

export interface Recheck { kept: FoundDetail[]; dropped: Array<{ detail: DetailName; value: string; why: string }>; wantedCount: number; foundCount: number }

/** The details a payment has: the counter never counts one it lacks (spine 18 default). */
export function wantedDetails(p: PaymentFacts): DetailName[] {
  const wanted: DetailName[] = ["amount"];
  if (p.supplierName) wanted.push("supplier");
  wanted.push("date");
  if (p.reference) wanted.push("reference");
  if (p.iban) wanted.push("iban");
  return wanted;
}

const norm = (s: string) => s.normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

/** "17/10/2026", "17.10.2026", "17-10-2026" or "2026-10-17" -> "2026-10-17"; anything else null. */
export function isoDateOf(text: string): string | null {
  const t = text.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const eu = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : eu ? [eu[3], eu[2], eu[1]] : [];
  if (!y || !m || !d) return null;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return date.getUTCDate() === Number(d) && date.getUTCMonth() === Number(m) - 1 ? date.toISOString().slice(0, 10) : null;
}

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

/** Why one detail does not hold against the payment, or null when it does. */
function failure(d: FoundDetail, p: PaymentFacts, w: DateWindow): string | null {
  switch (d.detail) {
    case "amount": return amountCents(d.value) === p.amountCents ? null : `the paper's amount is not ${p.amountCents} cents to the cent`;
    case "supplier": {
      const a = norm(d.value), b = norm(p.supplierName ?? "");
      return a.length >= 3 && b.length >= 3 && (a.includes(b) || b.includes(a)) ? null : "the name is not the supplier's";
    }
    case "date": {
      const iso = isoDateOf(d.value);
      if (iso === null) return "not a date";
      const delta = dayNumber(iso) - dayNumber(p.date);
      return delta >= -w.daysBefore && delta <= w.daysAfter ? null : "the date is outside the camera's window";
    }
    case "reference": {
      const digits = structuredDigits(d.value);
      if (digits !== null && !structuredRefValid(d.value)) return "the structured reference fails its checksum";
      const want = structuredDigits(p.reference ?? "") ?? norm(p.reference ?? "");
      return (digits ?? norm(d.value)) === want ? null : "the reference is not the payment's";
    }
    case "iban":
      if (!ibanValid(d.value)) return "the IBAN fails its check digits";
      return compactIban(d.value) === compactIban(p.iban ?? "") ? null : "the IBAN is not the payment's";
  }
}

/** Keeps each wanted detail that holds (the first one per detail); every other claim is dropped with its reason. */
export function recheckDetails(found: readonly FoundDetail[], p: PaymentFacts, w: DateWindow = CAMERA_DATE_WINDOW): Recheck {
  const wanted = wantedDetails(p);
  const kept: FoundDetail[] = [];
  const dropped: Recheck["dropped"] = [];
  for (const d of found) {
    const why = !wanted.includes(d.detail) ? "the payment has no such detail" : kept.some((k) => k.detail === d.detail) ? "already found" : failure(d, p, w);
    if (why === null) kept.push(d.detail === "iban" || d.detail === "reference" ? { ...d, checksumOk: true } : d);
    else dropped.push({ detail: d.detail, value: d.value, why });
  }
  return { kept, dropped, wantedCount: wanted.length, foundCount: kept.length };
}
