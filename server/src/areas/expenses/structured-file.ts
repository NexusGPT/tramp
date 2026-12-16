import { ReadValues, V2 } from "@tramp/contracts";
import { ApiFailure } from "../../ports/index.js";

const tag = (xml: string, names: readonly string[]): string | null => {
  for (const n of names) {
    const m = new RegExp(`<(?:[A-Za-z0-9]+:)?${n}\\b[^>]*>([^<]{1,200})</(?:[A-Za-z0-9]+:)?${n}>`).exec(xml);
    if (m?.[1] !== undefined) return m[1].trim();
  }
  return null;
};

/**
 * The values of a structured invoice: UBL 2.1 (`<Invoice>` of urn:oasis…:Invoice-2) or Factur-X / ZUGFeRD
 * (`<rsm:CrossIndustryInvoice>`). Read from the XML's own fields, never guessed: a missing field stays null.
 */
export function readStructured(xml: string): ReadValues {
  const ubl = /<(?:[A-Za-z0-9]+:)?Invoice\b[^>]*urn:oasis:names:specification:ubl:schema:xsd:Invoice-2/.test(xml);
  const cii = /<(?:[A-Za-z0-9]+:)?CrossIndustryInvoice\b/.test(xml);
  if (!ubl && !cii) throw new ApiFailure("invalid", "the file is not a UBL or Factur-X invoice", { fields: [{ path: "body.file", problem: "not UBL or Factur-X" }] });
  const names = ubl ? ["PayableAmount", "TaxInclusiveAmount"] : ["GrandTotalAmount", "DuePayableAmount"];
  const amount = tag(xml, names);
  // the invoice's own currency (UBL and CII carry it as currencyID; CII may give InvoiceCurrencyCode): never assumed euros
  const attr = new RegExp(`<(?:[A-Za-z0-9]+:)?(?:${names.join("|")})\\b[^>]*currencyID="([A-Z]{3})"`).exec(xml)?.[1] ?? tag(xml, ["DocumentCurrencyCode", "InvoiceCurrencyCode"]);
  const currency = attr !== null && (V2.CURRENCY_LIST as readonly string[]).includes(attr) ? attr : null;
  const units = currency === null ? 2 : V2.CURRENCY_MINOR_UNITS[currency as V2.CurrencyCode];
  const shape = units === 0 ? /^\d+$/ : /^\d+(\.\d{1,2})?$/;
  const cents = amount !== null && currency !== null && shape.test(amount) ? Math.round(Number(amount) * 10 ** units) : null;
  const rawDate = tag(xml, ubl ? ["IssueDate"] : ["DateTimeString"]);
  const date = rawDate === null ? null : /^\d{8}$/.test(rawDate) ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6)}` : /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
  return ReadValues.parse({
    supplier: tag(xml, ubl ? ["RegistrationName", "Name"] : ["Name"]),
    invoiceNumber: tag(xml, ubl ? ["ID"] : ["ID"]),
    total: cents === null || currency === null ? null : { cents, currency },
    vat: null,
    date,
    dueOn: null,
    reference: null,
    iban: null,
    confidence: { supplier: 1, total: 1, date: 1, reference: 1 },
  });
}
