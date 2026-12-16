import type { EInvoice } from "./types.js";
import { milli, spacedIban } from "./types.js";
import { blocks, cents, isoDate, path, text } from "./xml.js";

/**
 * UN/CEFACT Cross Industry Invoice (the XML inside Factur-X and ZUGFeRD 2). Fields of EN 16931: BT-1 invoice number
 * (ExchangedDocument/ID), BT-2 issue date, BT-9 due date, BT-27 seller name, BT-84 IBAN, BT-83 payment reference,
 * BT-110 VAT total, BT-112 grand total, BT-131 line net amount.
 */
export function isCii(xml: string): boolean {
  return /<(?:[\w.-]+:)?CrossIndustryInvoice[\s>]/.test(xml);
}

export function parseCii(xml: string): EInvoice {
  const settlement = blocks(xml, "ApplicableHeaderTradeSettlement")[0] ?? "";
  const summation = blocks(settlement, "SpecifiedTradeSettlementHeaderMonetarySummation")[0] ?? "";
  const lines = blocks(xml, "IncludedSupplyChainTradeLineItem").map((item) => ({
    description: path(item, "SpecifiedTradeProduct", "Name"),
    amountCents: cents(path(item, "SpecifiedTradeSettlementLineMonetarySummation", "LineTotalAmount")) ?? 0,
    quantityMilli: milli(text(item, "BilledQuantity")),
  }));
  return {
    format: "factur_x",
    number: path(xml, "ExchangedDocument", "ID"),
    issuedOn: isoDate(path(xml, "ExchangedDocument", "IssueDateTime", "DateTimeString")),
    dueOn: isoDate(path(settlement, "SpecifiedTradePaymentTerms", "DueDateDateTime", "DateTimeString")),
    supplierName: path(xml, "SellerTradeParty", "Name"),
    currency: text(settlement, "InvoiceCurrencyCode") ?? "EUR",
    totalCents: cents(text(summation, "GrandTotalAmount")),
    vatCents: cents(text(summation, "TaxTotalAmount")),
    iban: spacedIban(text(settlement, "IBANID")),
    reference: text(settlement, "PaymentReference"),
    lines,
  };
}
