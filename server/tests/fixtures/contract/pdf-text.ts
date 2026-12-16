import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PdfPort } from "../../../src/ports/index.js";

/** Readers of a drawn sheet for the PDF specs: the content stream's own texts, and poppler's pdftotext. */
export type SheetInput = Parameters<PdfPort["expectedDocument"]>[0];

/** Garage Nordique, journey 3 of docs/JOURNEYS.md (contracts/examples/getMovement.garage-nordique.json). */
export const GARAGE_NORDIQUE: SheetInput = {
  language: "en",
  entityName: "Centre Aurore",
  supplier: "Garage Nordique",
  amount: { cents: 173140, currency: "EUR" },
  paidOn: "2026-10-17",
  reference: "GN-0937",
  accountLabel: "BNP 2204",
};

export const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

/** The texts the content stream shows, unescaped: an in-file reader, independent of the writer's helpers. */
export function shownTexts(bytes: Uint8Array): string[] {
  const file = latin1(bytes);
  const stream = /stream\n([\s\S]*?)\nendstream/.exec(file)?.[1] ?? "";
  const out: string[] = [];
  for (const m of stream.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)) {
    out.push((m[1] ?? "").replace(/\\([0-7]{3}|.)/g, (_, e: string) => (e.length === 3 ? String.fromCharCode(parseInt(e, 8)) : e)));
  }
  return out;
}

export const hasPdftotext = (() => {
  try {
    execFileSync("pdftotext", ["-v"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
})();

/** The page's text as poppler's pdftotext reads it: a reader that shares no code with tramp. */
export function popplerText(bytes: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), "tramp-pdf-"));
  const file = join(dir, "sheet.pdf");
  writeFileSync(file, bytes);
  return execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
}
