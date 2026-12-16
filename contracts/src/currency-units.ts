/**
 * tramp's currencies with no runtime dependency: the web bundle imports this file alone
 * (`@tramp/contracts/currency-units`) to format money without pulling in zod and every schema.
 * The single source: contracts/src/v2/primitives.ts re-exports both constants from here.
 */
/**
 * ISO 4217 exponent of each currency (docs/spec/multi-entity.md 5.1, constant CURRENCY_MINOR_UNITS).
 * TOTAL over CURRENCY_LIST; it also holds a few exponent-3 and exponent-0 currencies the list does not accept,
 * so the rule "cents = minor units" can be checked on them.
 */
export const CURRENCY_MINOR_UNITS = {
  EUR: 2, USD: 2, JPY: 0, BGN: 2, CZK: 2, DKK: 2, GBP: 2, HUF: 2, PLN: 2, RON: 2, SEK: 2, CHF: 2, ISK: 0, NOK: 2,
  TRY: 2, AUD: 2, BRL: 2, CAD: 2, CNY: 2, HKD: 2, IDR: 2, ILS: 2, INR: 2, KRW: 0, MXN: 2, MYR: 2, NZD: 2, PHP: 2,
  SGD: 2, THB: 2, ZAR: 2, KWD: 3, BHD: 3, JOD: 3, OMR: 3, TND: 3,
} as const;

/**
 * CURRENCY_LIST (multi-entity.md section 7): EUR plus the currencies the European Central Bank publishes a daily
 * reference rate for. BGN stays after the ECB dropped it (Bulgaria joined the euro on 1 Jan 2026): "a currency the
 * ECB drops stays for stored amounts". `[proposed]` until the daily job reads the list from the ECB file.
 */
export const CURRENCY_LIST = [
  "EUR", "USD", "JPY", "BGN", "CZK", "DKK", "GBP", "HUF", "PLN", "RON", "SEK", "CHF", "ISK", "NOK", "TRY", "AUD",
  "BRL", "CAD", "CNY", "HKD", "IDR", "ILS", "INR", "KRW", "MXN", "MYR", "NZD", "PHP", "SGD", "THB", "ZAR",
] as const satisfies readonly (keyof typeof CURRENCY_MINOR_UNITS)[];
