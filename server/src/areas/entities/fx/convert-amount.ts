import { IsoDate, V2 } from "@tramp/contracts";
import { z } from "zod";
import { dbOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { parseInput } from "../input.js";
import { rateLabel, ratesAround } from "./rates.js";

const Query = z
  .object({
    amount: z.string().transform((text, c) => {
      try {
        const parsed: unknown = JSON.parse(text);
        return parsed;
      } catch {
        c.addIssue({ code: "custom", message: "amount is a JSON Money: {\"cents\":10000,\"currency\":\"CHF\"}" });
        return z.NEVER;
      }
    }).pipe(V2.Money),
    to: V2.CurrencyCode,
    date: IsoDate,
  })
  .strict();

export interface ConvertedAnswer {
  amount: V2.Money;
  rateId: string | null;
  rateIds: string[];
  rateDate: string | null;
  rateLabel: string | null;
}

/**
 * GET /v1/fx-rates/convert (convertAmount, rules 2 and 3): the amount at the ECB rate of the item's own date, else the
 * last earlier rate within FX_RATE_LOOKBACK_DAYS, rounded once half up (the contract's convertMoney). Beyond the
 * look-back: 409 conflict "rate unavailable" naming the currency and the date. Reads rates only: no organisation data.
 */
export async function convertAmount(ctx: UseCaseContext, query: unknown): Promise<ConvertedAnswer> {
  const q = parseInput(Query, query);
  const rates = await ratesAround(dbOf(ctx).pool, [q.amount.currency, q.to], q.date);
  let converted: V2.Converted;
  try {
    converted = V2.convertMoney(q.amount, q.to, q.date, rates);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    if (why.startsWith("refused: no ECB rate")) throw new ApiFailure("conflict", `rate unavailable: ${why.slice("refused: ".length)}`);
    throw new ApiFailure("invalid", why);
  }
  return {
    amount: converted.money,
    rateId: converted.rateIds[0] ?? null,
    rateIds: converted.rateIds,
    rateDate: converted.rateDate,
    rateLabel: rateLabel(converted.rateDate),
  };
}
