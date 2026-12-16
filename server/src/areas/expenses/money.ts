import { V2 } from "@tramp/contracts";
import { ApiFailure } from "../../ports/index.js";
import { areaPort } from "../../ports/v2/index.js";
import type { ExpenseFacts } from "./load.js";

/**
 * Money of an expense (CORE-SEAMS-V2 round 3 "A read amount keeps its currency", "A foreign bill on version 1
 * screens"). A payment is in its account's currency; the bank may also give the card's original amount in another
 * currency. The policy's lines are in euros: a payment in another currency is compared with them only through its
 * euro value at the ECB rate of its date (svc-entities' fx port, V2.convertMoney), and that value always says it is
 * converted and from which rate. Two currencies are never added or compared as they are.
 */
export interface Amount { cents: number; currency: string }
export interface EuroValue { cents: number; converted: boolean; rateDate: string | null }

export const paymentOf = (x: Pick<ExpenseFacts, "amountCents" | "amountCurrency">): Amount => ({ cents: x.amountCents, currency: x.amountCurrency });
export const originalOf = (x: Pick<ExpenseFacts, "originalCents" | "originalCurrency">): Amount | null =>
  x.originalCents !== null && x.originalCurrency !== null ? { cents: x.originalCents, currency: x.originalCurrency } : null;

const isCurrency = (c: string): c is V2.CurrencyCode => (V2.CURRENCY_LIST as readonly string[]).includes(c);

/** The euro value of an amount on a date: itself for euros; converted through the fx port; null with no port or no rate. */
export async function euroValueOf(amount: Amount, date: string): Promise<EuroValue | null> {
  if (amount.currency === "EUR") return { cents: amount.cents, converted: false, rateDate: null };
  if (!isCurrency(amount.currency)) return null;
  let fx;
  try {
    fx = areaPort("fx");
  } catch (error) {
    if (error instanceof ApiFailure && error.code === "not_built") return null;
    throw error;
  }
  const rates = await fx.ratesAround({ currencies: [amount.currency], date });
  if (V2.pickRate(rates, amount.currency, date) === null) return null;
  const c = V2.convertMoney({ cents: amount.cents, currency: amount.currency }, "EUR", date, rates);
  return { cents: c.money.cents, converted: true, rateDate: c.rateDate };
}

/** The euro value of an expense's payment, for the policy's euro lines (null: no rate, so no euro line can be judged). */
export const euroOfPayment = (x: Pick<ExpenseFacts, "amountCents" | "amountCurrency" | "date">): Promise<EuroValue | null> => euroValueOf(paymentOf(x), x.date);

/** €1,234.50 for euros; "USD 1,234.50" for another currency, with the currency's own minor units (JPY has none). */
export function moneyText(m: Amount): string {
  const decimals = isCurrency(m.currency) ? V2.CURRENCY_MINOR_UNITS[m.currency] : 2;
  const whole = Math.floor(m.cents / 10 ** decimals).toLocaleString("en-GB");
  const part = decimals === 0 ? "" : `.${String(m.cents % 10 ** decimals).padStart(decimals, "0")}`;
  return m.currency === "EUR" ? `€${whole}${part}` : `${m.currency} ${whole}${part}`;
}

/** The payment as the contract's Money (an approval's amount): its own currency, never relabelled. */
export function paymentMoney(x: Pick<ExpenseFacts, "amountCents" | "amountCurrency">): V2.Money {
  if (!isCurrency(x.amountCurrency)) throw new ApiFailure("internal", `the payment's currency ${x.amountCurrency} is not in tramp's list`);
  return { cents: x.amountCents, currency: x.amountCurrency };
}
