import { z } from "zod";
import { Iban, IsoDate } from "@tramp/contracts";
import type { Money, ReadValues } from "@tramp/contracts";

/**
 * The answer a reading model gives, for BOTH model routes (platform AI task and own key).
 * Every field carries the text the model read and its confidence. Amounts travel as decimal TEXT
 * ("1731.40"), never as a JSON number, so no float ever touches money (docs/CONTRACT.md "## Money").
 * No numeric or length constraint sits in this schema: structured outputs refuse them, so the mapper
 * below enforces every bound in code.
 */
const ReadField = z
  .object({
    value: z.string().nullable().describe("The text as printed on the document, or null when it is not there."),
    confidence: z.number().describe("How sure the model is of this value, from 0 to 1."),
  })
  .strict();

export const ModelAnswer = z
  .object({
    supplier: ReadField.describe("The company that issued the document."),
    invoiceNumber: ReadField.describe("The document's own number, e.g. GN-0937."),
    total: ReadField.describe("Total to pay, VAT included, as a plain decimal with a dot: 1731.40."),
    vat: ReadField.describe("VAT amount, as a plain decimal with a dot: 300.49."),
    currency: z.string().nullable().describe("ISO 4217 code of the amounts, e.g. EUR."),
    date: ReadField.describe("Issue date, YYYY-MM-DD."),
    dueOn: ReadField.describe("Due date, YYYY-MM-DD."),
    reference: ReadField.describe("Payment reference to quote: the structured reference (+++090/1122/33417+++) when printed, else null."),
    iban: ReadField.describe("The supplier's bank account (IBAN) printed for payment."),
  })
  .strict();
export type ModelAnswer = z.infer<typeof ModelAnswer>;

/** The JSON schema sent to a model (structured outputs). Built from ModelAnswer, never written twice. */
export function modelAnswerJsonSchema(): Record<string, unknown> {
  const { $schema: _dropped, ...schema } = z.toJSONSchema(ModelAnswer) as Record<string, unknown>;
  return schema;
}

/** The instruction both model routes give. The platform AI task carries this text verbatim. */
export const READER_INSTRUCTIONS = [
  "You read one supplier invoice or bill (a photo or a PDF) for a Belgian company's accountant.",
  "Fill every field of the answer from what is PRINTED on the document. Never guess: a field that is not printed is null with confidence 0.",
  "Amounts: plain decimal with a dot and two decimals, no thousands separator, no currency sign (1731.40).",
  "Dates: YYYY-MM-DD. Read '15 Oct 2026' as 2026-10-15; read 05/10/2026 as day 5, month 10 (Belgian order).",
  "Reference: the structured payment reference (+++ddd/dddd/ddddd+++) when printed; otherwise null.",
  "Confidence: 1 when the value is printed clearly and unambiguously, lower when blurred, cut or ambiguous.",
].join("\n");

const DECIMAL = /^(\d{1,12})(?:\.(\d{1,2}))?$/;

/** "1731.40" → 173140. Anything that is not a plain dot decimal is refused: "1.731,40" never becomes 1.73. */
export function decimalToCents(text: string): number | null {
  const m = DECIMAL.exec(text.trim());
  if (m === null) return null;
  const whole = Number(m[1]);
  const fraction = Number((m[2] ?? "0").padEnd(2, "0"));
  const cents = whole * 100 + fraction;
  return Number.isSafeInteger(cents) ? cents : null;
}

function clamp(confidence: number): number {
  if (!Number.isFinite(confidence)) return 0;
  return Math.min(1, Math.max(0, confidence));
}

type Read<T> = { value: T | null; confidence: number };

function text(field: z.infer<typeof ReadField>): Read<string> {
  const value = field.value?.trim() ?? "";
  return value === "" ? { value: null, confidence: 0 } : { value, confidence: clamp(field.confidence) };
}

function parsed<T>(field: z.infer<typeof ReadField>, parse: (s: string) => T | null): Read<T> {
  const t = text(field);
  if (t.value === null) return { value: null, confidence: 0 };
  const value = parse(t.value);
  return value === null ? { value: null, confidence: 0 } : { value, confidence: t.confidence };
}

function money(field: z.infer<typeof ReadField>, currency: string | null): Read<Money> {
  // Version 1 is EUR only: an amount in another currency is not read (never converted).
  if (currency !== null && currency.trim().toUpperCase() !== "EUR") return { value: null, confidence: 0 };
  return parsed(field, (s) => {
    const cents = decimalToCents(s);
    return cents === null ? null : { cents, currency: "EUR" as const };
  });
}

const isoDate = (s: string): string | null => (IsoDate.safeParse(s).success ? s : null);
const iban = (s: string): string | null => {
  const upper = s.toUpperCase().replace(/\s+/g, " ");
  return Iban.safeParse(upper).success ? upper : null;
};

/**
 * Maps a model answer to the contract's ReadValues.
 * Reference rule: when no payment reference is printed, the invoice number is the reference the payer
 * quotes (the demo payment of Garage Nordique carries 'GN-0937'), with the invoice number's confidence.
 * The contract keeps a confidence for supplier, total, date and reference only; the model's confidence on
 * the other four fields decides only whether the value is kept (a value with confidence 0 is still kept).
 */
export function toReadValues(answer: ModelAnswer): ReadValues {
  const supplier = text(answer.supplier);
  const invoiceNumber = text(answer.invoiceNumber);
  const printedReference = text(answer.reference);
  const reference = printedReference.value !== null ? printedReference : invoiceNumber;
  const total = money(answer.total, answer.currency);
  const vat = money(answer.vat, answer.currency);
  const date = parsed(answer.date, isoDate);
  const dueOn = parsed(answer.dueOn, isoDate);
  const bankAccount = parsed(answer.iban, iban);
  return {
    supplier: supplier.value,
    invoiceNumber: invoiceNumber.value,
    total: total.value,
    vat: vat.value,
    date: date.value,
    dueOn: dueOn.value,
    reference: reference.value,
    iban: bankAccount.value,
    confidence: {
      supplier: supplier.confidence,
      total: total.confidence,
      date: date.confidence,
      reference: reference.confidence,
    },
  };
}
