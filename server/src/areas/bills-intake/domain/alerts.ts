import { UNUSUAL_AMOUNT_RED, UNUSUAL_AMOUNT_YELLOW } from "../constants.js";

/**
 * BILL-72: the scan that runs when a bill's supplier is set. A new IBAN (not among the supplier's known accounts) is
 * red; an amount far above usual (UNUSUAL_AMOUNT_FACTOR times the median of the last bills: yellow at 3, red at 10);
 * a name on the file that is not the supplier's name is yellow. Pure: the caller loads the facts and writes the rows.
 */
export type AlertKind = "new_bank_account" | "unusual_amount" | "name_mismatch";
export interface AlertFound {
  kind: AlertKind;
  severity: "yellow" | "red";
  detail: string;
}
export interface ScanFacts {
  iban: string | null;
  knownIbans: readonly string[];
  totalCents: number | null;
  /** Totals of the supplier's previous bills, newest first (the caller takes the last 12). */
  previousTotals: readonly number[];
  supplierName: string;
  readName: string | null;
}

const compact = (s: string) => s.replace(/\s+/g, "").toUpperCase();
const words = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2);

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

export function scanBill(f: ScanFacts): AlertFound[] {
  const found: AlertFound[] = [];
  if (f.iban !== null && !f.knownIbans.map(compact).includes(compact(f.iban))) {
    found.push({ kind: "new_bank_account", severity: "red", detail: `${f.iban} is not one of ${f.supplierName}'s known accounts` });
  }
  const usual = median(f.previousTotals);
  if (f.totalCents !== null && usual !== null && usual > 0) {
    const times = f.totalCents / usual;
    if (times >= UNUSUAL_AMOUNT_YELLOW) {
      found.push({ kind: "unusual_amount", severity: times >= UNUSUAL_AMOUNT_RED ? "red" : "yellow", detail: `${times.toFixed(1)} times the median of the last ${f.previousTotals.length} bills` });
    }
  }
  if (f.readName !== null) {
    const known = new Set(words(f.supplierName));
    if (words(f.readName).length > 0 && !words(f.readName).some((w) => known.has(w))) {
      found.push({ kind: "name_mismatch", severity: "yellow", detail: `the file names "${f.readName}", the supplier is ${f.supplierName}` });
    }
  }
  return found;
}
