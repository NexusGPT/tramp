import { V2 } from "@tramp/contracts";
import type pg from "pg";
import { z } from "zod";

const Row = z.object({
  id: z.string(),
  currency: z.string(),
  rate_date: z.string(),
  micros: z.string().regex(/^\d+$/).transform(Number).refine(Number.isSafeInteger, "rate over the safe integer range"),
  per_euro_currency: z.string(),
  read_at: z.string(),
});

const SELECT = `SELECT id, currency, to_char(rate_date, 'YYYY-MM-DD') AS rate_date, per_euro_micros::text AS micros, per_euro_currency,
  to_char(read_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS read_at FROM fx_rate WHERE per_euro_per = 'euro'`;

export interface StoredRate extends V2.FxRateRow {
  readAt: string;
}

function toRate(raw: unknown): StoredRate {
  const r = Row.parse(raw);
  const currency = V2.FxRate.shape.currency.parse(r.currency);
  return { id: r.id, currency, rateDate: r.rate_date, perEuro: { micros: r.micros, currency, per: "euro" }, readAt: r.read_at };
}

/** The stored ECB rates of these currencies published between two dates, both included (fx_rate has no organisation). */
export async function ratesBetween(pool: pg.Pool, currencies: readonly string[], from: string, to: string): Promise<StoredRate[]> {
  const r = await pool.query(`${SELECT} AND currency = ANY($1::text[]) AND rate_date BETWEEN $2::date AND $3::date ORDER BY currency, rate_date, id`, [
    [...currencies],
    from,
    to,
  ]);
  return r.rows.map(toRate);
}

/** The day `days` before an ISO date. */
export function daysBefore(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
}

/** The rates convertMoney may use for an item of `date`: that day and the FX_RATE_LOOKBACK_DAYS before it. */
export async function ratesAround(pool: pg.Pool, currencies: readonly string[], date: string): Promise<StoredRate[]> {
  const foreign = currencies.filter((c) => c !== "EUR");
  if (foreign.length === 0) return [];
  return ratesBetween(pool, foreign, daysBefore(date, V2.FX_RATE_LOOKBACK_DAYS), date);
}

/** "rate of 13 Nov": how a screen names the rate a conversion used (ENT-19). */
export function rateLabel(rateDate: string | null): string | null {
  if (rateDate === null) return null;
  const d = new Date(`${rateDate}T12:00:00Z`);
  return `rate of ${d.getUTCDate()} ${d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })}`;
}
