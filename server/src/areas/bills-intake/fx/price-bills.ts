import { V2 } from "@tramp/contracts";
import { ApiFailure } from "../../../ports/index.js";
import { areaPort } from "../../../ports/v2/index.js";
import type { AreaPorts } from "../../../ports/v2/index.js";

/**
 * A foreign bill on version 1 screens (docs/CORE-SEAMS-V2.md): the amount a screen shows and sums is the euro value at
 * the ECB rate of the bill's date (the last rate on or before it, V2.convertMoney through svc-entities' fx port); the
 * bill's own amount travels beside it. With no rate known (or no fx port yet), the euro value is null: the bill shows
 * its own amount, is left out of euro sums and says so (`original.rateDate` null).
 */
export interface PriceableRow {
  id: string;
  total_cents: string | null;
  total_currency?: string | null;
  vat_cents: string | null;
  vat_currency?: string | null;
  issued_on: string | null;
  created_at: Date;
}
export interface Original {
  amount: { cents: number; currency: string };
  rateDate: string | null;
}

const brusselsDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" }).format(at);
const foreign = (r: PriceableRow) => r.total_currency !== null && r.total_currency !== undefined && r.total_currency !== "EUR";

/** The rates the fx port knows around each foreign bill's date; none when the port is not built yet. */
async function ratesFor(rows: readonly PriceableRow[]): Promise<V2.FxRateRow[]> {
  const wanted = rows.filter(foreign);
  if (wanted.length === 0) return [];
  let fx: AreaPorts["fx"];
  try {
    fx = areaPort("fx");
  } catch (error) {
    if (error instanceof ApiFailure && error.code === "not_built") return [];
    throw error;
  }
  const byDate = new Map<string, Set<string>>();
  for (const r of wanted) byDate.set(r.issued_on ?? brusselsDay(r.created_at), (byDate.get(r.issued_on ?? brusselsDay(r.created_at)) ?? new Set()).add(String(r.total_currency)));
  const out: V2.FxRateRow[] = [];
  for (const [date, currencies] of byDate) out.push(...(await fx.ratesAround({ currencies: [...currencies], date })));
  return out;
}

function toEuro(cents: string | null, currency: string, date: string, rates: readonly V2.FxRateRow[]): { cents: string | null; rateDate: string | null } {
  if (cents === null) return { cents: null, rateDate: V2.pickRate(rates, currency, date)?.rateDate ?? null };
  if (V2.pickRate(rates, currency, date) === null) return { cents: null, rateDate: null };
  const c = V2.convertMoney({ cents: Number(cents), currency: currency as V2.CurrencyCode }, "EUR", date, rates);
  return { cents: String(c.money.cents), rateDate: c.rateDate };
}

/** The rows with euro totals (null when no rate is known) and, per foreign bill id, its own amount and rate date. */
export async function priceBillRows<R extends PriceableRow>(rows: readonly R[]): Promise<{ rows: R[]; originals: Map<string, Original> }> {
  const rates = await ratesFor(rows);
  const originals = new Map<string, Original>();
  const priced = rows.map((r) => {
    if (!foreign(r)) return r;
    const currency = String(r.total_currency);
    const date = r.issued_on ?? brusselsDay(r.created_at);
    const total = toEuro(r.total_cents, currency, date, rates);
    const vat = toEuro(r.vat_cents, String(r.vat_currency ?? currency), date, rates);
    if (r.total_cents !== null) originals.set(r.id, { amount: { cents: Number(r.total_cents), currency }, rateDate: total.rateDate });
    return { ...r, total_cents: total.cents, total_currency: "EUR", vat_cents: total.cents === null ? null : vat.cents, vat_currency: "EUR" };
  });
  return { rows: priced, originals };
}
