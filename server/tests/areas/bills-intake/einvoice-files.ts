/**
 * Neutral e-invoice TEST files (invented data, no page drawn): a Factur-X PDF is one blank page plus the embedded
 * CII XML `factur-x.xml` (FlateDecode), as the Factur-X 1.0 / ZUGFeRD 2 profile puts it; a Peppol file is the UBL
 * XML alone. Built here byte by byte so the test states every value the reader must find.
 */
import { deflateSync } from "node:zlib";

export interface InvoiceFacts {
  number: string;
  issued: string; // YYYYMMDD
  due: string | null; // YYYYMMDD
  seller: string;
  iban: string;
  reference: string;
  lines: Array<{ name: string; net: string }>;
  vat: string;
  total: string;
}

/** DT-2026-121 of journey J1: €412.00, issued 14 Nov 2026, two lines, 30-day terms (no due date printed). */
export const DT_121: InvoiceFacts = {
  number: "DT-2026-121",
  issued: "20261114",
  due: null,
  seller: "Delvaux Transport & Logistique BVBA",
  iban: "BE68 5390 0754 7034", // the IBAN registry's own Belgian example: a valid checksum
  reference: "+++090/9337/55493+++", // the Belgian reference example: 0909337554 mod 97 = 93
  lines: [
    { name: "Transport Liege - Namur, 14 Nov", net: "200.00" },
    { name: "Waiting time, 2 hours", net: "140.50" },
  ],
  vat: "71.50",
  total: "412.00",
};

export function ciiXml(f: InvoiceFacts): string {
  const line = (l: InvoiceFacts["lines"][number], i: number) =>
    `<ram:IncludedSupplyChainTradeLineItem><ram:AssociatedDocumentLineDocument><ram:LineID>${i + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>` +
    `<ram:SpecifiedTradeProduct><ram:Name>${l.name}</ram:Name></ram:SpecifiedTradeProduct>` +
    `<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">1.000</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>` +
    `<ram:SpecifiedLineTradeSettlement><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${l.net}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement>` +
    `</ram:IncludedSupplyChainTradeLineItem>`;
  const due = f.due === null ? "" : `<ram:SpecifiedTradePaymentTerms><ram:DueDateDateTime><udt:DateTimeString format="102">${f.due}</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>`;
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" ` +
    `xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">` +
    `<rsm:ExchangedDocument><ram:ID>${f.number}</ram:ID><ram:TypeCode>380</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">${f.issued}</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>` +
    `<rsm:SupplyChainTradeTransaction>${f.lines.map(line).join("")}` +
    `<ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>${f.seller.replace("&", "&amp;")}</ram:Name></ram:SellerTradeParty></ram:ApplicableHeaderTradeAgreement>` +
    `<ram:ApplicableHeaderTradeSettlement><ram:PaymentReference>${f.reference}</ram:PaymentReference><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>` +
    `<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${f.iban.replace(/\s+/g, "")}</ram:IBANID></ram:PayeePartyCreditorFinancialAccount></ram:SpecifiedTradeSettlementPaymentMeans>` +
    `${due}<ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:TaxBasisTotalAmount>${f.lines.reduce((s, l) => s + Number(l.net), 0).toFixed(2)}</ram:TaxBasisTotalAmount>` +
    `<ram:TaxTotalAmount currencyID="EUR">${f.vat}</ram:TaxTotalAmount><ram:GrandTotalAmount>${f.total}</ram:GrandTotalAmount><ram:DuePayableAmount>${f.total}</ram:DuePayableAmount>` +
    `</ram:SpecifiedTradeSettlementHeaderMonetarySummation></ram:ApplicableHeaderTradeSettlement></rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>`
  );
}

/** One blank page with the CII XML embedded as `factur-x.xml` (FlateDecode). */
export function facturXPdf(f: InvoiceFacts): Uint8Array {
  const packed = deflateSync(Buffer.from(ciiXml(f), "utf8"));
  const head = Buffer.from(
    "%PDF-1.7\n" +
      "1 0 obj\n<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(factur-x.xml) 4 0 R] >> >> /AF [4 0 R] >>\nendobj\n" +
      "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n" +
      "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>\nendobj\n" +
      "4 0 obj\n<< /Type /Filespec /F (factur-x.xml) /UF (factur-x.xml) /AFRelationship /Data /EF << /F 5 0 R >> >>\nendobj\n" +
      `5 0 obj\n<< /Type /EmbeddedFile /Subtype /text#2Fxml /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`,
    "latin1",
  );
  const tail = Buffer.from("\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n", "latin1");
  return new Uint8Array(Buffer.concat([head, packed, tail]));
}

/** The same facts as a Peppol BIS 3 (UBL 2.1) invoice. */
export function ublXml(f: InvoiceFacts): string {
  const d = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  const line = (l: InvoiceFacts["lines"][number], i: number) =>
    `<cac:InvoiceLine><cbc:ID>${i + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">${l.net}</cbc:LineExtensionAmount><cac:Item><cbc:Name>${l.name}</cbc:Name></cac:Item></cac:InvoiceLine>`;
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">` +
    `<cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID><cbc:ID>${f.number}</cbc:ID><cbc:IssueDate>${d(f.issued)}</cbc:IssueDate>` +
    `${f.due === null ? "" : `<cbc:DueDate>${d(f.due)}</cbc:DueDate>`}<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode><cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>` +
    `<cac:AccountingSupplierParty><cac:Party><cac:PartyName><cbc:Name>${f.seller.replace("&", "&amp;")}</cbc:Name></cac:PartyName></cac:Party></cac:AccountingSupplierParty>` +
    `<cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode><cbc:PaymentID>${f.reference}</cbc:PaymentID><cac:PayeeFinancialAccount><cbc:ID>${f.iban.replace(/\s+/g, "")}</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>` +
    `<cac:TaxTotal><cbc:TaxAmount currencyID="EUR">${f.vat}</cbc:TaxAmount></cac:TaxTotal>` +
    `<cac:LegalMonetaryTotal><cbc:TaxInclusiveAmount currencyID="EUR">${f.total}</cbc:TaxInclusiveAmount><cbc:PayableAmount currencyID="EUR">${f.total}</cbc:PayableAmount></cac:LegalMonetaryTotal>` +
    `${f.lines.map(line).join("")}</Invoice>`
  );
}
