import type { Subject } from "../adapters/subject-store.js";
import { decimalOf } from "./rules.js";

/** One column of an export layout (export_layout.columns): what it holds, or a fixed value; hidden columns are left out. */
export interface LayoutColumn {
  name: string;
  content: string | null;
  fixedValue: string | null;
  shown: boolean;
  order: number;
}

/** The standard layout (preset `standard`): one row per line of each subject. */
export const STANDARD_COLUMNS: LayoutColumn[] = [
  ["Date", "date"],
  ["Entity", "entity"],
  ["Counterparty", "counterparty"],
  ["Reference", "reference"],
  ["Amount", "amount"],
  ["Currency", "currency"],
  ["Account code", "account_code"],
  ["Account name", "account_name"],
  ["Memo", "memo"],
  ["tramp id", "subject_id"],
].map(([name, content], i) => ({ name: name!, content: content!, fixedValue: null, shown: true, order: i + 1 }));

/** RFC 4180 field: quoted when it holds a separator, a quote or a line break; a leading = + - @ is neutralised. */
export function csvField(value: string): string {
  const safe = /^[=+\-@]/.test(value) && !/^-?\d/.test(value) ? `'${value}` : value;
  return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * The export file (SYNC-25): a header row, then one row per line of each subject. Refunds are written negative when
 * the layout says so. Each extra field column ("field:Project") reads the line's coded value.
 */
export function exportCsv(subjects: readonly Subject[], entityName: string, columns: readonly LayoutColumn[], refundsNegative: boolean): string {
  const shown = [...columns].filter((c) => c.shown).sort((a, b) => a.order - b.order);
  const out = [shown.map((c) => csvField(c.name)).join(",")];
  for (const s of subjects) {
    for (const line of s.lines) {
      const cents = Math.abs(line.amountCents) * (refundsNegative && s.direction === "in" ? -1 : 1);
      const cell: Record<string, string> = {
        date: s.date,
        entity: entityName,
        counterparty: s.counterparty,
        reference: s.reference ?? "",
        amount: decimalOf(cents, s.currency),
        currency: s.currency,
        account_code: line.accountCode ?? "",
        account_name: line.accountName ?? "",
        memo: line.memo ?? "",
        subject_id: s.movementId,
      };
      out.push(shown.map((c) => csvField(c.fixedValue ?? (c.content?.startsWith("field:") ? (line.values[c.content.slice(6)] ?? "") : (cell[c.content ?? ""] ?? "")))).join(","));
    }
  }
  return `${out.join("\r\n")}\r\n`;
}

/** The chart file of a file connection (4.6): columns code and name; a row with no code is refused with its line. */
export function parseChartCsv(text: string): { options: Array<{ code: string; name: string }>; refused: Array<{ line: number; problem: string }> } {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const sep = (lines[0] ?? "").includes(";") ? ";" : ",";
  const head = (lines[0] ?? "").split(sep).map((h) => h.trim().toLowerCase());
  const codeAt = head.indexOf("code");
  const nameAt = head.indexOf("name");
  if (codeAt < 0 || nameAt < 0) return { options: [], refused: [{ line: 1, problem: "the first row must name the columns code and name" }] };
  const options: Array<{ code: string; name: string }> = [];
  const refused: Array<{ line: number; problem: string }> = [];
  lines.slice(1).forEach((raw, i) => {
    if (raw.trim() === "") return;
    const cells = raw.split(sep).map((c) => c.trim().replace(/^"(.*)"$/, "$1"));
    const code = cells[codeAt] ?? "";
    if (code === "") refused.push({ line: i + 2, problem: "no code" });
    else options.push({ code, name: cells[nameAt] || code });
  });
  return { options, refused };
}
