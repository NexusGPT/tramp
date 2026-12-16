import { V2 } from "@tramp/contracts";

/**
 * A CSV file of rows (docs/DIGEST-V2.md "Escaping rule"): every cell goes through V2.csvCell, so a value starting
 * with = + - @ tab or CR never runs as a formula. UTF-8 with a byte-order mark, so a spreadsheet reads accents right.
 */
export function csvOf(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | number>>): Uint8Array {
  const line = (cells: ReadonlyArray<string | number>) => cells.map((c) => (typeof c === "number" ? String(c) : V2.csvCell(c))).join(",");
  const text = [line(header), ...rows.map(line)].join("\r\n") + "\r\n";
  return new TextEncoder().encode(`﻿${text}`);
}

/** Cents as a plain decimal amount of the currency (EUR: 2 places), for a spreadsheet column. */
export function amountText(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** A bank account number masked to its last 4 characters (section 7 "Exports" `[proposed]`). */
export function maskAccount(value: string): string {
  const compact = value.replace(/\s+/g, "");
  return compact.length <= 4 ? compact : `${"•".repeat(compact.length - 4)}${compact.slice(-4)}`;
}
