import { isCii, parseCii } from "./cii.js";
import { embeddedXml } from "./pdf.js";
import type { EInvoice } from "./types.js";
import { isUbl, parseUbl } from "./ubl.js";

export type { EInvoice } from "./types.js";

/**
 * Layer 2 of the bill reader (bill-pay.md section 7): a file that carries its own data is parsed, never guessed, and
 * no engine is called. Factur-X / ZUGFeRD: the CII XML inside a PDF. Peppol: a UBL XML file (or a CII one). Any other
 * file answers null and goes to layer 3.
 */
export function readEInvoice(file: { bytes: Uint8Array; contentType: string; fileName: string }): EInvoice | null {
  const candidates = isXmlFile(file) ? [Buffer.from(file.bytes).toString("utf8")] : embeddedXml(file.bytes);
  for (const xml of candidates) {
    if (isCii(xml)) return withSource(parseCii(xml), file);
    if (isUbl(xml)) return parseUbl(xml);
  }
  return null;
}

function isXmlFile(file: { contentType: string; fileName: string }): boolean {
  return /xml/i.test(file.contentType) || /\.xml$/i.test(file.fileName);
}

/** A bare CII XML file (no PDF around it) is a Peppol-style CII message, not a Factur-X. */
function withSource(invoice: EInvoice, file: { contentType: string; fileName: string }): EInvoice {
  return isXmlFile(file) ? { ...invoice, format: "cii" } : invoice;
}
