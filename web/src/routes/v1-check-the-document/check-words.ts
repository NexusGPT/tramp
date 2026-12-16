import type { Schemas } from "../../api/index";

/**
 * Everything "Check the document" says, derived from the service's answers. Pure: no React, no request, so every
 * wording is testable on its own (check-words.test.ts). The phone's twin is ios/Tramp/Features/CheckDocument/
 * CheckDocumentContent.swift; the words follow the drawn web screen (mockups/journeys/hand-ops.js).
 */
export type CheckAnswer = Schemas["AddDocumentResponse"];
export type Movement = Schemas["GetMovementResponse"];
export type Money = Schemas["Money"];
export type DetailKey = "supplier" | "total" | "date" | "reference";
export type RowVerdict = "match" | "differ" | "missing";

export interface DetailRow {
  key: DetailKey;
  label: string;
  onDocument: string;
  onPayment: string;
  verdict: RowVerdict;
}

export interface CheckWords {
  /** "receipt" for a till receipt or a web order, "invoice" when the document carries an invoice number. */
  noun: "receipt" | "invoice";
  supplier: string;
  initials: string;
  /** "Payment of 12 Nov 2026", the account, and how the document arrived. */
  meta: string[];
  paidLabel: string;
  amount: Money | null;
  summary: string;
  summaryTone: "ok" | "wait" | "neutral";
  rows: DetailRow[];
  verdict: CheckAnswer["check"]["verdict"];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A contract calendar date (YYYY-MM-DD) as the drawn screens write it: "12 Nov 2026". Fixed English months. */
export function dayLong(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return date;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** €64.99, from the contract's minor units (for the table cells; the lead figure uses the kit's Money part). */
/** A read total may be in any listed currency (CORE-SEAMS-V2 "A read amount keeps its currency"); euros show as €. */
export function moneyText(m: { cents: number; currency: string }): string {
  const whole = Math.trunc(Math.abs(m.cents) / 100).toLocaleString("en-GB");
  const minor = String(Math.abs(m.cents) % 100).padStart(2, "0");
  const sign = m.cents < 0 ? "−" : "";
  return m.currency === "EUR" ? `${sign}€${whole}.${minor}` : `${sign}${whole}.${minor} ${m.currency}`;
}

/** Two letters for the supplier's round mark: "Bol.com" → "BO", "Garage Nordique" → "GN". */
export function initialsOf(name: string): string {
  const words = name.split(/[\s\-&]+/).filter((w) => /[A-Za-zÀ-ÿ]/.test(w));
  if (words.length >= 2) return (words[0]![0]! + words[1]![0]!).toUpperCase();
  return (words[0] ?? name).replace(/[^A-Za-zÀ-ÿ]/g, "").slice(0, 2).toUpperCase() || "?";
}

const SOURCE_WORDS: Record<string, string> = {
  photo: "Photo taken on the phone",
  upload: "Added from a file",
  mailbox: "Found in the mailbox",
  extension: "Captured from your browser",
};

const LABELS: Record<DetailKey, string> = { supplier: "Supplier", total: "Total", date: "Date", reference: "Reference" };

function row<T>(key: DetailKey, c: { onDocument: T | null; onPayment: T | null; equal: boolean }, show: (v: T) => string): DetailRow {
  const onPayment = c.onPayment === null ? "None" : show(c.onPayment);
  if (c.onDocument === null) return { key, label: LABELS[key], onDocument: "Not found", onPayment, verdict: "missing" };
  return { key, label: LABELS[key], onDocument: show(c.onDocument), onPayment, verdict: c.equal ? "match" : "differ" };
}

export function detailRows(check: CheckAnswer["check"]): DetailRow[] {
  const d = check.details;
  return [
    row("supplier", d.supplier, (v) => v),
    row("total", d.total, moneyText),
    row("date", d.date, dayLong),
    row("reference", d.reference, (v) => v),
  ];
}

function summaryOf(check: CheckAnswer["check"]): Pick<CheckWords, "summary" | "summaryTone"> {
  if (check.verdict === "unreadable") return { summary: "tramp could not read this document", summaryTone: "neutral" };
  const tone = check.verdict === "match" ? "ok" : "wait";
  return { summary: `${check.equalCount} of 4 details fit`, summaryTone: tone };
}

export function checkWords(answer: CheckAnswer, movement: Movement | undefined): CheckWords {
  const { check, document } = answer;
  const supplier = movement?.expected.supplier ?? check.details.supplier.onPayment ?? document.supplier ?? "Payment";
  const paidOn = movement?.expected.paidOn ?? check.details.date.onPayment;
  const meta = [paidOn ? `Payment of ${dayLong(paidOn)}` : "Payment"];
  if (movement) meta.push(movement.expected.accountLabel);
  const source = SOURCE_WORDS[document.source];
  if (source) meta.push(source);
  return {
    noun: document.invoiceNumber ? "invoice" : "receipt",
    supplier,
    initials: initialsOf(supplier),
    meta,
    paidLabel: paidOn ? `Paid ${dayLong(paidOn)}` : "Paid",
    amount: movement?.expected.amount ?? check.details.total.onPayment ?? null,
    ...summaryOf(check),
    rows: detailRows(check),
    verdict: check.verdict,
  };
}
