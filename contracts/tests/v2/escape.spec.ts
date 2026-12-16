import { describe, expect, it } from "vitest";
import { csvCell, escapeHtml } from "../../src/v2/index.js";

/**
 * SPEC SOURCE: docs/DIGEST-V2.md "Escaping rule". A supplier name, a memo or a mail subject is outside text: it
 * reaches an email, a notice, a PDF or a CSV only through these two helpers (or a framework's text binding).
 */
describe("the escaping rule", () => {
  it("V2-ESC-01 HTML: the five characters are escaped, nothing else changes", () => {
    expect(escapeHtml(`<b>Delvaux & Fils</b> "SA" l'atelier`)).toBe("&lt;b&gt;Delvaux &amp; Fils&lt;/b&gt; &quot;SA&quot; l&#39;atelier");
    expect(escapeHtml("Café Liège")).toBe("Café Liège");
  });

  it("V2-ESC-02 CSV: a cell that a spreadsheet would read as a formula starts with an apostrophe; quotes double", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+32 2 000 00 01")).toBe(`"'+32 2 000 00 01"`);
    expect(csvCell("-12")).toBe(`"'-12"`);
    expect(csvCell("@sum")).toBe(`"'@sum"`);
    expect(csvCell("Garage Nordique; Liège")).toBe(`"Garage Nordique; Liège"`);
    expect(csvCell(173140)).toBe("173140");
    expect(csvCell(null)).toBe("");
  });
});
