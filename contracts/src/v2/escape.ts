/**
 * THE ESCAPING RULE of version 2 (docs/DIGEST-V2.md). Every value that came from outside (a supplier name, a memo,
 * a mail subject, an AI answer, a person's name) is TEXT, never markup or a formula:
 * - a web or phone screen shows it through the framework's text binding only (React children, SwiftUI Text);
 *   never dangerouslySetInnerHTML, never an attributed string built from it;
 * - an email, a notice, a PDF or any HTML string built by the service passes it through escapeHtml;
 * - a CSV or spreadsheet export writes each cell through csvCell (formula injection: = + - @ tab CR);
 * - a value in a URL goes through encodeURIComponent; a value in SQL goes as a parameter, never in the text.
 */
const HTML: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => HTML[c] ?? c);
}

/** One CSV cell: numbers as written; text quoted, quotes doubled, a leading = + - @ tab or CR made inert with an apostrophe. */
export function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  const inert = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${inert.replace(/"/g, '""')}"`;
}
