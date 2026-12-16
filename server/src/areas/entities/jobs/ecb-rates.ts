import { V2 } from "@tramp/contracts";
import { lastWorkingDay } from "../../../adapters/ecb/index.js";
import type { JobContext } from "../../../jobs/context.js";
import type { AreaRunTime } from "../../../ports/v2/index.js";
import { daysBefore } from "../fx/rates.js";
import { hasColumn } from "../columns.js";
import { idWith } from "../input.js";

/** multi-entity.md FX_RATE_JOB_TIME: the ECB publishes in the afternoon; from 17:00 Europe/Brussels on a working day. */
export const FX_RATE_JOB_HOUR = 17;

function brusselsHour(now: string): number {
  return Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Europe/Brussels" }).format(new Date(now)));
}

/**
 * The day whose rates should be stored by now: today from 17:00 on a working day, else the working day before.
 * Exported for the tests: the job asks the ECB only while that day's rates are missing (safe to run twice).
 */
export function dueRateDate(time: AreaRunTime): string {
  const working = lastWorkingDay(time.today) === time.today;
  if (working && brusselsHour(time.now) >= FX_RATE_JOB_HOUR) return time.today;
  return lastWorkingDay(daysBefore(time.today, 1));
}

/** Every currency the ECB publishes a euro rate for (multi-entity.md CURRENCY_LIST): the contract's codes but EUR. */
export const ECB_CURRENCIES: readonly string[] = V2.CurrencyCode.options.filter((c) => c !== "EUR");

/**
 * entities.ecb_rates: asks the ecb port (ports/v2/outside.ts) for the due day's rates of the currencies not stored
 * yet for that day, and stores each answered rate once per (currency, date) (the unique key of fx_rate). The request
 * carries a date and currency codes only: no organisation data leaves (ENT-HR-14). With no port, or a port that
 * answers no rate (this copy's fake), nothing is stored: a rate is never invented in a running service.
 */
export async function runEcbRates(ctx: JobContext, time: AreaRunTime): Promise<{ stored: number; asked: boolean }> {
  const port = ctx.ports.ecb;
  if (port === undefined) {
    ctx.log("warn", "entities.ecb_rates.no_port", { note: "ports.ecb is absent: no rate read" });
    return { stored: 0, asked: false };
  }
  if (!(await hasColumn(ctx.db.pool, "fx_rate", "id"))) {
    ctx.log("warn", "entities.ecb_rates.no_store", { note: "fx_rate has no table on this database (before migration 0003)" });
    return { stored: 0, asked: false };
  }
  const due = dueRateDate(time);
  const held = await ctx.db.pool.query<{ currency: string }>(`SELECT currency FROM fx_rate WHERE rate_date = $1::date`, [due]);
  const have = new Set(held.rows.map((r) => r.currency));
  const missing = ECB_CURRENCIES.filter((c) => !have.has(c));
  if (missing.length === 0) return { stored: 0, asked: false };
  const rows = await port.ratesOn({ date: due, currencies: missing });
  let stored = 0;
  for (const r of rows) {
    const currency = V2.CurrencyCode.safeParse(r.currency);
    const date = V2.IsoDate.safeParse(r.date);
    if (!currency.success || currency.data === "EUR" || !date.success || !Number.isSafeInteger(r.rateMicros) || r.rateMicros <= 0) {
      ctx.log("warn", "entities.ecb_rates.row_refused", { currency: r.currency, date: r.date });
      continue;
    }
    const res = await ctx.db.pool.query(
      `INSERT INTO fx_rate (id, currency, rate_date, per_euro_micros, per_euro_currency, per_euro_per, source, read_at)
       VALUES ($1, $2, $3::date, $4, $2, 'euro', 'ecb', $5::timestamptz) ON CONFLICT (currency, rate_date) DO NOTHING`,
      [idWith("fxr"), currency.data, date.data, r.rateMicros, time.now],
    );
    stored += res.rowCount ?? 0;
  }
  ctx.log("info", "entities.ecb_rates", { due, asked: missing.length, answered: rows.length, stored });
  return { stored, asked: true };
}
