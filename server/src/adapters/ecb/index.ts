import type { EcbPort } from "../../ports/v2/outside.js";

/**
 * adapter-ecb: the European Central Bank's euro reference rates (multi-entity.md FX_RATE_SOURCE, spine 12), behind the
 * version 2 outside port `ecb` (server/src/ports/v2/outside.ts). The port is asked a DATE and CURRENCY CODES only:
 * nothing of an organisation (a name, an id, an amount) can reach the ECB (ENT-HR-14).
 * - `fake` (every test and this copy's default): records each request for recorded(); answers the rates it was
 *   given at creation, none by default, so a running service never stores an invented rate as the ECB's.
 * - `live`: one GET of the ECB's public history file. Not wired until a setting chooses it (core seam:
 *   TRAMP_ECB_MODE in env.ts); no test runs it.
 */
export const ECB_HIST_90D_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml";
export const ECB_HIST_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.xml";

export interface EcbRow {
  currency: string;
  /** The ECB publication date, YYYY-MM-DD. */
  date: string;
  /** Units of the currency for 1 EUR, in millionths (the contract's Rate, per euro). */
  rateMicros: number;
}

/** "1.0812" → 1081200; refuses a rate with more than 6 decimals or any other shape (never a float on the way). */
export function microsOf(decimal: string): number {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(decimal.trim());
  if (m === null) throw new Error(`ECB rate not understood: ${decimal}`);
  const micros = Number(m[1]) * 1_000_000 + Number((m[2] ?? "").padEnd(6, "0"));
  if (!Number.isSafeInteger(micros) || micros <= 0) throw new Error(`ECB rate out of range: ${decimal}`);
  return micros;
}

/** The ECB XML (daily or history): each Cube time='YYYY-MM-DD' holds Cube currency='USD' rate='1.0812' rows. */
export function parseEcbCubes(xml: string): EcbRow[] {
  const rows: EcbRow[] = [];
  for (const day of xml.split(/<Cube\s+time=/).slice(1)) {
    const date = /^['"](\d{4}-\d{2}-\d{2})['"]/.exec(day)?.[1];
    if (date === undefined) throw new Error("ECB file: a Cube time without a date");
    for (const x of day.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]/g)) rows.push({ currency: x[1]!, date, rateMicros: microsOf(x[2]!) });
  }
  if (rows.length === 0) throw new Error("ECB file lists no rate");
  return rows;
}

/** The rows of the last publication on or before `date`, for the currencies asked (all when none is named). */
export function publishedOn(rows: readonly EcbRow[], date: string, currencies: readonly string[]): EcbRow[] {
  const day = rows.map((r) => r.date).filter((d) => d <= date).sort().pop();
  return rows.filter((r) => r.date === day && (currencies.length === 0 || currencies.includes(r.currency)));
}

/** The last working day (Monday to Friday) on or before a date. */
export function lastWorkingDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** A rate a test hands the fake: with its own publication date, or the last working day on or before the asked date. */
export type FakeRate = Omit<EcbRow, "date"> & { date?: string };

/** Invented per-euro rates a TEST may hand the fake (the repository holds no real market data). */
export const TEST_RATES: readonly FakeRate[] = [
  { currency: "USD", rateMicros: 1_080_000 },
  { currency: "CHF", rateMicros: 931_200 },
  { currency: "GBP", rateMicros: 830_000 },
  { currency: "JPY", rateMicros: 162_500_000 },
];

export function createEcbPort(mode: "fake", opts?: { rates?: readonly FakeRate[] }): EcbPort & { recorded(): Promise<Array<Record<string, unknown>>> };
export function createEcbPort(mode: "live", opts?: { fetch?: typeof fetch; today?: () => string }): EcbPort;
export function createEcbPort(mode: "fake" | "live", opts: { rates?: readonly FakeRate[]; fetch?: typeof fetch; today?: () => string } = {}): EcbPort {
  if (mode === "fake") {
    // the WHOLE request as sent, deep-copied: a field the port does not expect stays visible to a check (ENT-HR-14)
    const asked: Array<Record<string, unknown>> = [];
    const rates = opts.rates ?? [];
    return {
      async ratesOn(input) {
        asked.push(structuredClone({ ...input }));
        const published = lastWorkingDay(input.date);
        return rates
          .filter((r) => input.currencies.length === 0 || input.currencies.includes(r.currency))
          .map((r) => ({ currency: r.currency, rateMicros: r.rateMicros, date: r.date ?? published }));
      },
      recorded: async () => structuredClone(asked),
    };
  }
  const get = opts.fetch ?? fetch;
  const today = opts.today ?? (() => new Date().toISOString().slice(0, 10));
  return {
    async ratesOn(input) {
      const recent = Date.parse(`${today()}T00:00:00Z`) - Date.parse(`${input.date}T00:00:00Z`) <= 85 * 86_400_000;
      const url = recent ? ECB_HIST_90D_URL : ECB_HIST_URL;
      const res = await get(url, { method: "GET", headers: { accept: "application/xml" } });
      const body = await res.text();
      if (!res.ok) throw new Error(`ECB answered ${res.status} for ${url}: ${body.slice(0, 300)}`);
      return publishedOn(parseEcbCubes(body), input.date, input.currencies);
    },
  };
}
