import type { EInvoice } from "./types.js";
import { milli, spacedIban } from "./types.js";
import { blocks, cents, isoDate, path, text } from "./xml.js";

/** Peppol BIS Billing 3 (UBL 2.1 Invoice): the same EN 16931 fields, in UBL's names. */
export function isUbl(xml: string): boolean {
  return /<(?:[\w.-]+:)?Invoice[\s>]/.test(xml) && xml.includes("urn:oasis:names:specification:ubl:schema:xsd:Invoice-2");
}

/** The header of the document: everything before its first InvoiceLine (a line has its own cbc:ID). */
const headerOf = (xml: string) => xml.split(/<(?:[\w.-]+:)?InvoiceLine[\s>]/)[0] ?? xml;

export function parseUbl(xml: string): EInvoice {
  const head = headerOf(xml);
  const totals = blocks(head, "LegalMonetaryTotal")[0] ?? "";
  const means = blocks(head, "PaymentMeans")[0] ?? "";
  const lines = blocks(xml, "InvoiceLine").map((line) => ({
    description: path(line, "Item", "Name"),
    amountCents: cents(text(line, "LineExtensionAmount")) ?? 0,
    quantityMilli: milli(text(line, "InvoicedQuantity")),
  }));
  const withoutParties = head.replace(/<(?:[\w.-]+:)?(AccountingSupplierParty|AccountingCustomerParty|PaymentMeans)[\s>][\s\S]*?<\/(?:[\w.-]+:)?\1>/g, "");
  return {
    format: "ubl",
    number: text(withoutParties, "ID"),
    issuedOn: isoDate(text(head, "IssueDate")),
    dueOn: isoDate(text(head, "DueDate")),
    supplierName: path(head, "AccountingSupplierParty", "PartyName", "Name"),
    currency: text(head, "DocumentCurrencyCode") ?? "EUR",
    totalCents: cents(text(totals, "PayableAmount")),
    vatCents: cents(path(head, "TaxTotal", "TaxAmount")),
    iban: spacedIban(path(means, "PayeeFinancialAccount", "ID")),
    reference: text(means, "PaymentID"),
    lines,
  };
}
