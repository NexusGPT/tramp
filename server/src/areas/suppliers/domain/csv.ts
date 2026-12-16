import { V2 } from "@tramp/contracts";

/**
 * The supplier file of SUP-14 and SUP-15 (template download, import): comma-separated, a header row. Every cell
 * leaves through the contract's one escaping rule, V2.csvCell (docs/DIGEST-V2.md): text quoted, and a cell a
 * spreadsheet would run as a formula (= + - @, tab, carriage return) made inert with a leading quote (HR-SUP-12).
 */

/** A whole file: the header, then one line per row, each line ended by a line feed. */
export function toCsv(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | number | null>>): string {
  return [header.map((h) => V2.csvCell(h)).join(","), ...rows.map((r) => r.map((c) => V2.csvCell(c)).join(","))].join("\n") + "\n";
}

/** Parses a CSV text into rows of cells (quotes, doubled quotes and line breaks inside quotes are read). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i] as string;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** The rows of a file as records keyed by the header's lowercase names. */
export function csvRecords(text: string): Array<Record<string, string>> {
  const [header, ...rows] = parseCsv(text);
  if (header === undefined) return [];
  const keys = header.map((h) => h.trim().toLowerCase());
  return rows.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}
