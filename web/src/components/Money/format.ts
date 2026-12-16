import { V2 } from "@tramp/contracts";

/** The locale of the drawn screens: €1,633.46 (comma for thousands, point for the minor units). */
export const MONEY_LOCALE = "en-IE";

export interface MoneyParts {
  /** The sign and the main units with their currency mark, as written: "−€1,633" */
  whole: string;
  /** The minor units with their separator, as written: ".46" ("" for a currency with none, such as JPY). */
  minor: string;
  /** The whole amount in one string: "−€1,633.46" */
  full: string;
}

declare global {
  namespace Intl {
    interface NumberFormat {
      /** ES2023 (Intl.NumberFormat v3): a decimal string is formatted exactly, with no float in between. */
      formatToParts(value: string): NumberFormatPart[];
    }
  }
}

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(currency: V2.CurrencyCode, locale: string): Intl.NumberFormat {
  const key = `${locale}|${currency}`;
  let f = formatters.get(key);
  if (!f) {
    const digits = minorDigits(currency);
    f = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      signDisplay: "negative",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    formatters.set(key, f);
  }
  return f;
}

/** The number of minor units of a currency, from the contract (ISO 4217), never from the browser:
 *  the browser's own table says 0 for HUF and IDR where the contract stores 2 (measured 15 Dec). */
export function minorDigits(currency: V2.CurrencyCode): number {
  return V2.CURRENCY_MINOR_UNITS[currency];
}

/** Whole minor units as an exact decimal string: 173140 with 2 digits is "1731.40"; no float is involved. */
export function decimalString(cents: number, digits: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error(`refused: ${cents} is not whole minor units`);
  if (digits === 0) return String(cents);
  const s = String(cents).padStart(digits + 1, "0");
  return `${s.slice(0, -digits)}.${s.slice(-digits)}`;
}

type Amount = V2.Money | V2.SignedMoney;

function isNegative(m: Amount): boolean {
  return "sign" in m && m.sign === "negative" && m.cents > 0;
}

/** Splits an amount into what the look draws large and what it draws small. */
export function moneyParts(m: Amount, locale = MONEY_LOCALE): MoneyParts {
  const digits = minorDigits(m.currency);
  const text = (isNegative(m) ? "-" : "") + decimalString(m.cents, digits);
  const parts = formatter(m.currency, locale).formatToParts(text);
  let whole = "";
  let minor = "";
  let inMinor = false;
  for (const p of parts) {
    if (p.type === "decimal") inMinor = true;
    const v = p.type === "minusSign" ? "−" : p.value;
    if (inMinor && (p.type === "decimal" || p.type === "fraction")) minor += v;
    else whole += v;
  }
  return { whole, minor, full: whole + minor };
}

/** The amount in one string, for a title, a tooltip or a screen reader. */
export function formatMoney(m: Amount, locale = MONEY_LOCALE): string {
  return moneyParts(m, locale).full;
}
