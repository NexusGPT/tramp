import type { Bench } from "./bench.js";

/**
 * An ECB rate for the tests, stored where svc-entities' real fx port reads it (the fx_rate store): the bill screens
 * convert through that port (areaPort("fx").ratesAround), never through a test stand-in.
 */
export async function useRate(bench: Bench, currency: string, rateDate: string, perEuroMicros: number): Promise<void> {
  await bench.rows(
    `INSERT INTO fx_rate (id, currency, rate_date, per_euro_micros, per_euro_currency, per_euro_per, source, read_at) VALUES ($1, $2, $3::date, $4, $2, 'euro', 'ecb', ($3::date + time '16:00') AT TIME ZONE 'Europe/Brussels')
     ON CONFLICT (currency, rate_date) DO NOTHING`,
    [`fxr_${currency.toLowerCase()}${rateDate.replace(/-/g, "")}`, currency, rateDate, perEuroMicros],
  );
}
