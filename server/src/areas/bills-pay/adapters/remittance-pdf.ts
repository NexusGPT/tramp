import { drawText, PAGE, writeOnePagePdf } from "../../../adapters/pdf/pdf-writer.js";

/**
 * The remittance advice (BILL-64) as a one-page A4 PDF, drawn with the service's own dependency-free writer. Plain
 * label and value lines only: no logo, no look-alike of a bank document. The same lines always give the same bytes.
 */
export function drawRemittancePdf(title: string, lines: ReadonlyArray<readonly [string, string]>): Uint8Array {
  const left = 56;
  let y = PAGE.height - 72;
  const parts: string[] = [drawText(title, { x: left, y, font: "bold", size: 16 })];
  y -= 36;
  for (const [label, value] of lines) {
    parts.push(drawText(label, { x: left, y, font: "regular", size: 10, grey: 0.4 }));
    parts.push(drawText(value, { x: left + 140, y, font: "regular", size: 10 }));
    y -= 20;
  }
  return writeOnePagePdf(parts.join("\n"), title);
}
