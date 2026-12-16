import { IsoDate, V2 } from "@tramp/contracts";
import { z } from "zod";
import { dbOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { invalidField, parseInput } from "../input.js";
import { ratesBetween } from "./rates.js";

/** multi-entity.md section 6: a rates list spans at most 366 days. */
export const FX_RATES_MAX_DAYS = 366;

const Query = z.object({ currency: V2.CurrencyCode, from: IsoDate, to: IsoDate }).strict();

/** GET /v1/fx-rates (listFxRates): the stored ECB rates of one currency between two dates, with their read time. */
export async function listFxRates(ctx: UseCaseContext, query: unknown): Promise<{ rates: V2.FxRate[] }> {
  const q = parseInput(Query, query);
  const span = (Date.parse(`${q.to}T00:00:00Z`) - Date.parse(`${q.from}T00:00:00Z`)) / 86_400_000;
  if (span < 0) throw invalidField("to", "the end date is before the start date");
  if (span > FX_RATES_MAX_DAYS) throw invalidField("to", `at most ${FX_RATES_MAX_DAYS} days`);
  if (q.currency === "EUR") return { rates: [] };
  const rows = await ratesBetween(dbOf(ctx).pool, [q.currency], q.from, q.to);
  return { rates: rows.map((r) => V2.FxRate.parse({ id: r.id, currency: r.currency, rateDate: r.rateDate, perEuro: r.perEuro, source: "ecb", readAt: r.readAt })) };
}
