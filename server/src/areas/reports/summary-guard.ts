import type { ReportResult } from "./engine/run.js";

/**
 * REP-09 and section 7 "Questions in plain words": the AI proposes, the engine's numbers are the answer. A summary
 * is shown only when EVERY number it states appears in the result: a money figure as one of the result's amounts,
 * a plain number as a count, a record count, or a number printed in a group's label (a period, a name). Otherwise
 * the summary is withheld and the screen shows the table alone. svc-ai-helpers calls this after the engine ran the
 * proposed definition (ai-agents.md AI-15).
 */
export interface GuardedSummary {
  summary: string | null;
  withheld: boolean;
  /** The figures of the summary no value of the result holds, as written. */
  unmatched: string[];
}

const NUMBER = /(€|EUR\s?)?(\d{1,3}(?:[ ,.  ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(\s?%)?/g;

interface Figure {
  text: string;
  /** In cents when the figure is money (a currency sign or two decimals), else null. */
  cents: number | null;
  /** The plain number, for a count (null when it has decimals). */
  whole: number | null;
}

/** Reads every figure of a text; "1,731.40", "1.731,40" and "1 731,40" all read as 173140 cents. */
export function figuresOf(text: string): Figure[] {
  const out: Figure[] = [];
  for (const m of text.matchAll(NUMBER)) {
    const raw = m[2] ?? "";
    const decimals = /[.,](\d{1,2})$/.exec(raw);
    const isMoney = m[1] !== undefined || (decimals !== null && decimals[1]?.length === 2);
    const intPart = (decimals ? raw.slice(0, decimals.index) : raw).replace(/[ ,.  ]/g, "");
    const frac = decimals ? (decimals[1] ?? "").padEnd(2, "0") : "00";
    const whole = Number(intPart);
    if (!Number.isSafeInteger(whole)) continue;
    out.push({ text: m[0].trim(), cents: isMoney ? whole * 100 + Number(frac) : null, whole: decimals ? null : whole });
  }
  return out;
}

/** Every value the result holds: amounts in cents, counts and record counts, numbers printed in labels. */
function valuesOf(result: ReportResult): { cents: Set<number>; numbers: Set<number> } {
  const cents = new Set<number>();
  const numbers = new Set<number>([result.rowCount]);
  const take = (values: ReportResult["total"]) => {
    for (const v of Object.values(values)) {
      if (typeof v === "number") numbers.add(v);
      else cents.add(v.cents);
    }
  };
  take(result.total);
  for (const row of result.rows) {
    take(row.values);
    numbers.add(row.records);
    for (const g of row.groups) for (const f of figuresOf(`${g.label} ${g.key}`)) if (f.whole !== null) numbers.add(f.whole);
    if (row.period !== null) for (const part of row.period.split("-")) numbers.add(Number(part));
  }
  return { cents, numbers };
}

export function guardSummary(summary: string | null, result: ReportResult): GuardedSummary {
  if (summary === null || summary.trim() === "") return { summary: null, withheld: false, unmatched: [] };
  const held = valuesOf(result);
  const unmatched = figuresOf(summary)
    .filter((f) => {
      if (f.cents !== null && held.cents.has(f.cents)) return false;
      if (f.whole !== null && (held.numbers.has(f.whole) || held.cents.has(f.whole * 100))) return false;
      return true;
    })
    .map((f) => f.text);
  return unmatched.length === 0 ? { summary, withheld: false, unmatched } : { summary: null, withheld: true, unmatched };
}
