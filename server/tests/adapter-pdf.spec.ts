import { describe, expect, it } from "vitest";
import { ServiceApi } from "@tramp/contracts";
import { createPdfPort } from "../src/adapters/pdf/index.js";
import { ApiFailure, readEnv } from "../src/ports/index.js";
import { GARAGE_NORDIQUE, hasPdftotext, latin1, popplerText, shownTexts, type SheetInput } from "./fixtures/contract/pdf-text.js";

const port = createPdfPort(readEnv({}));
describe("adapter-pdf: the expected-document sheet", () => {
  it("PDF-001 Garage Nordique: one page carrying the mark, EUR 1,731.40, 17 Oct and GN-0937", async () => {
    const out = await port.expectedDocument(GARAGE_NORDIQUE);
    expect(out.pages).toBe(1);
    const file = latin1(out.bytes);
    expect(file.startsWith("%PDF-1.4\n")).toBe(true);
    expect(file.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(file.match(/\/Type \/Page\b/g)).toHaveLength(1);
    expect(file).toContain("/Count 1");
    const texts = shownTexts(out.bytes);
    expect(texts).toContain("expected document, no accounting value");
    expect(texts).toContain("EUR 1,731.40");
    expect(texts).toContain("17 Oct 2026");
    expect(texts).toContain("GN-0937");
    expect(texts).toContain("Garage Nordique");
    expect(texts).toContain("BNP 2204");
  });

  it.runIf(hasPdftotext)("PDF-002 an outside PDF reader (poppler) reads the same four facts on the page", async () => {
    const text = popplerText((await port.expectedDocument(GARAGE_NORDIQUE)).bytes);
    for (const fact of ["expected document, no accounting value", "EUR 1,731.40", "17 Oct 2026", "GN-0937"]) expect(text).toContain(fact);
    expect(text.split("\f").filter((p) => p.trim().length > 0)).toHaveLength(1);
  });

  it("PDF-003 the cross-reference table points at every object and startxref at the table", async () => {
    const file = latin1((await port.expectedDocument(GARAGE_NORDIQUE)).bytes);
    const xrefAt = Number(/startxref\n(\d+)\n%%EOF/.exec(file)?.[1]);
    expect(file.slice(xrefAt, xrefAt + 5)).toBe("xref\n");
    const entries = [...file.slice(xrefAt).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(entries.length).toBe(7);
    entries.forEach((offset, i) => expect(file.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
    const length = Number(/\/Length (\d+) >>\nstream\n/.exec(file)?.[1]);
    const start = file.indexOf("stream\n") + "stream\n".length;
    expect(file.slice(start + length, start + length + "\nendstream".length)).toBe("\nendstream");
  });

  it("PDF-004 never reads like an invoice: no invoice number, VAT, total, due date or line items; says it is not one", async () => {
    const text = shownTexts((await port.expectedDocument(GARAGE_NORDIQUE)).bytes).join("\n");
    expect(text).toContain("This sheet is not an invoice and not a receipt.");
    expect(text).toContain("NOT AN INVOICE");
    for (const banned of [/invoice\s*(no|number|nr|#)/i, /\bVAT\b|\bTVA\b|\bBTW\b/i, /\btotal\b/i, /subtotal/i, /due date|échéance/i, /\bfacture\b|\bfactuur\b|\brechnung\b/i, /bill to/i, /\bqty\b|quantity|unit price/i]) {
      expect(text).not.toMatch(banned);
    }
  });

  it("PDF-005 a payment without reference says so instead of leaving a blank", async () => {
    const out = await port.expectedDocument({ ...GARAGE_NORDIQUE, reference: null });
    expect(out.pages).toBe(1);
    expect(shownTexts(out.bytes)).toContain("none on the payment");
  });

  it("PDF-006 brackets and backslashes in a name are escaped and come back whole", async () => {
    const supplier = "Garage (Nord) \\ Sud)(";
    const texts = shownTexts((await port.expectedDocument({ ...GARAGE_NORDIQUE, supplier })).bytes);
    expect(texts).toContain(supplier);
  });

  it("PDF-007 accents keep their letters; a sign outside the font becomes a plain letter or '?', never a broken file", async () => {
    const out = await port.expectedDocument({ ...GARAGE_NORDIQUE, supplier: "Société Générale Café Łódź", entityName: "Centre Aurore €" });
    const texts = shownTexts(out.bytes);
    expect(texts).toContain("Société Générale Café ?ódz");
    // the euro sign is WinAnsi byte 0x80, written as the octal escape \200
    expect(texts).toContain("Centre Aurore \u0080");
    expect(latin1(out.bytes).split("stream\n")[1]?.split("\nendstream")[0]).toMatch(/^[\x09\x0a\x0d\x20-\x7e]*$/);
  });

  it.runIf(hasPdftotext)("PDF-008 poppler reads the accented names and the euro sign exactly", async () => {
    const text = popplerText((await port.expectedDocument({ ...GARAGE_NORDIQUE, supplier: "Société Générale Café", entityName: "Centre Aurore €" })).bytes);
    expect(text).toContain("Société Générale Café");
    expect(text).toContain("Centre Aurore €");
  });

  it("PDF-009 a 400-character supplier name and a 90-letter word still give one page, cut with '...'", async () => {
    const supplier = `${"Garage Nordique Entretien ".repeat(16)}${"W".repeat(90)}`;
    const out = await port.expectedDocument({ ...GARAGE_NORDIQUE, supplier, accountLabel: "W".repeat(90) });
    expect(out.pages).toBe(1);
    expect(latin1(out.bytes).match(/\/Type \/Page\b/g)).toHaveLength(1);
    const texts = shownTexts(out.bytes);
    expect(texts.filter((t) => t.startsWith("Garage Nordique Entretien")).length).toBeLessThanOrEqual(3);
    expect(texts.some((t) => t.endsWith("..."))).toBe(true);
    const ys = [...latin1(out.bytes).matchAll(/ (\d+(?:\.\d+)?) Td /g)].map((m) => Number(m[1]));
    expect(Math.min(...ys)).toBeGreaterThan(40);
  });

  it("PDF-010 refuses what the contract refuses: another currency, negative or fractional cents, a bad date, an empty name", async () => {
    const bad: Array<[string, Partial<SheetInput>]> = [
      ["amount", { amount: { cents: 173140, currency: "USD" as "EUR" } }],
      ["amount", { amount: { cents: -1, currency: "EUR" } }],
      ["amount", { amount: { cents: 1731.4, currency: "EUR" } }],
      ["paidOn", { paidOn: "2026-02-30" }],
      ["paidOn", { paidOn: "17/10/2026" }],
      ["supplier", { supplier: "   " }],
      ["entityName", { entityName: "" }],
    ];
    for (const [field, change] of bad) {
      const err = await port.expectedDocument({ ...GARAGE_NORDIQUE, ...change }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ApiFailure);
      expect((err as ApiFailure).code).toBe("invalid");
      expect((err as ApiFailure).fields?.map((f) => f.path)).toContain(field);
    }
  });

  it("PDF-011 the same payment always gives the same bytes (no clock, no random id in the file)", async () => {
    const a = await port.expectedDocument(GARAGE_NORDIQUE);
    const b = await port.expectedDocument(GARAGE_NORDIQUE);
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
    expect(latin1(a.bytes)).not.toMatch(/CreationDate|ModDate/);
  });

  it("PDF-012 /health reads the port as live, in the contract's ConnectorHealth shape", () => {
    const health = ServiceApi.ConnectorHealth.parse(port.describe());
    expect(health.state).toBe("live");
  });
});
