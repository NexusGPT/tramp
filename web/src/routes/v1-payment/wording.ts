import type { components } from "../../api";

/**
 * The words of the Payment screen, built from the contract's values only (dates arrive as YYYY-MM-DD).
 * Pure functions, so the screen and the unit tests read the same sentences. The state words follow version 1's
 * phone screen (ios/Tramp/Features/Payment/PaymentWording.swift), so a payment reads the same on both.
 */
export type Movement = components["schemas"]["GetMovementResponse"];
export type StateTone = "late" | "wait" | "ok" | "muted" | "neutral";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-10-17" -> "17 Oct 2026". An unreadable date is shown as it came. */
export function fullDay(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return iso;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** "Garage Nordique" -> "GN"; "Cabinet Alpha Expertise" -> "CA"; "Lumen" -> "LU". */
export function initialsOf(name: string): string {
  const [first = "", second = ""] = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(" ").filter(Boolean);
  if (first === "") return "?";
  if (second === "") return first.slice(0, 2).toUpperCase();
  return (first.slice(0, 1) + second.slice(0, 1)).toUpperCase();
}

function firstName(name: string): string {
  return name.split(" ")[0] ?? name;
}

/** True while the payment still waits for its document (the drop zone shows). */
export function needsDocument(m: Movement): boolean {
  return m.direction === "out" && m.matchedDocument === null && (m.state === "late" || m.state === "waiting" || m.state === "handed_over");
}

/** The state under the amount: "Document missing · 31 days late". */
export function stateLine(m: Movement): { text: string; tone: StateTone } {
  const days = m.chase?.daysSincePayment;
  const missing = m.matchedDocument === null ? "Document missing · " : "";
  switch (m.state) {
    case "late":
      return { text: missing + (days === undefined ? "Late" : `${plural(days, "day")} late`), tone: "late" };
    case "waiting":
      return { text: missing + (days === undefined ? "Waiting" : `waiting ${plural(days, "day")}`), tone: "wait" };
    case "handed_over":
      return { text: `${missing}with ${firstName(m.chase?.handOverTo?.name ?? "the finance lead")}`, tone: "late" };
    case "reason_pending":
      return { text: "Reason sent", tone: "wait" };
    case "uncertain":
      return { text: "Check the match", tone: "wait" };
    case "paid_twice":
      return { text: "Paid twice", tone: "late" };
    case "matched":
      return { text: "Matched", tone: "ok" };
    case "no_document_needed":
      return { text: "No document needed", tone: "muted" };
    case "money_in":
      return { text: "Money in", tone: "neutral" };
  }
}

/** The label above the amount: "Paid 17 Oct 2026" or "Received 3 Nov 2026". */
export function paidLabel(m: Movement): string {
  return `${m.direction === "in" ? "Received" : "Paid"} ${fullDay(m.date)}`;
}

export type StepMark = "done" | "late" | "next";
export interface Step {
  over: string;
  name: string;
  mark: StepMark;
}

/** The three steps beside the amount: Paid, Document, Matched. */
export function steps(m: Movement): Step[] {
  const days = m.chase?.daysSincePayment;
  const closed = m.state === "matched" || m.state === "no_document_needed";
  const doc: Step = closed
    ? { over: m.state === "matched" ? "Added" : "Not needed", name: "Document", mark: "done" }
    : { over: days === undefined ? "Waiting" : plural(days, "day"), name: "Document", mark: m.state === "late" || m.state === "handed_over" ? "late" : "next" };
  return [
    { over: fullDay(m.date), name: m.direction === "in" ? "Received" : "Paid", mark: "done" },
    doc,
    { over: closed ? "Done" : "Then", name: "Matched", mark: closed ? "done" : "next" },
  ];
}

/** The path above the title: the caller's trail (`?trail=Books|Reports`), else Payments; then the company. */
export function trailOf(param: string | null, entityName: string): string[] {
  const given = (param ?? "").split("|").map((s) => s.trim()).filter(Boolean).slice(0, 6);
  return [...(given.length > 0 ? given : ["Payments"]), entityName];
}
