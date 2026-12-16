import { ApiFailure } from "../../../ports/http.js";

/**
 * The catalogue of notice kinds (notifications.md rule 7.2, NOTE-02). Each kind: its group, the channels it uses by
 * default, whether it is mandatory (rule 7.5) and its fixed title and body (no free text, lines 19 and 29).
 * The contract package holds no NOTICE_KINDS yet; this list is the area's own until the contract seat takes it.
 */
export const CHANNELS = ["push", "email", "slack", "teams", "google_chat"] as const;
export type Channel = (typeof CHANNELS)[number];
export const GROUPS = ["personal", "approvals_bills", "company", "bank_cash", "security"] as const;
export type Group = (typeof GROUPS)[number];
/** Order and fallback (rule 7.7): push, then the chat tools, then email. */
export const CHANNEL_ORDER: readonly Channel[] = ["push", "slack", "teams", "google_chat", "email"];

export interface NoticeKind {
  kind: string;
  group: Group;
  defaults: readonly Channel[];
  mandatory: boolean;
  title(f: Facts): string;
  body(f: Facts): string;
}
export type Facts = Record<string, unknown>;

const ALL: readonly Channel[] = CHANNELS;
const text = (f: Facts, key: string, fallback: string): string => {
  const v = f[key];
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return typeof v === "string" && v.trim() !== "" ? v : fallback;
};
/** "€1,731.40" from a Money fact { cents, currency } (the escaping rule applies where a template becomes HTML). */
export function amountText(f: Facts): string {
  const m = f["amount"];
  if (typeof m !== "object" || m === null) return "";
  const { cents, currency } = m as { cents?: unknown; currency?: unknown };
  if (typeof cents !== "number" || typeof currency !== "string") return "";
  const whole = Math.floor(cents / 100).toLocaleString("en-GB");
  const sign = currency === "EUR" ? "€" : `${currency} `;
  return `${sign}${whole}.${String(cents % 100).padStart(2, "0")}`;
}
const who = (f: Facts) => text(f, "supplier", text(f, "subject", "an item"));
const row = (kind: string, group: Group, defaults: readonly Channel[], mandatory: boolean, title: (f: Facts) => string, body: (f: Facts) => string): NoticeKind => ({
  kind,
  group,
  defaults,
  mandatory,
  title,
  // A body never goes out empty: version 1's push port refuses an empty body, and a caller may send no amount or month.
  body: (f) => body(f).trim() || "Open it in tramp.",
});

const KINDS: NoticeKind[] = [
  row("document_missing", "personal", ALL, false, (f) => `${who(f)} · ${amountText(f)}`, (f) => `Document missing · paid ${text(f, "paidOn", "")}`.trim()),
  row("document_matched", "personal", ALL, false, (f) => `Matched: ${who(f)}`, (f) => `${amountText(f)} · the document matches`),
  row("bill_to_approve", "approvals_bills", ALL, false, (f) => `${who(f)} · ${amountText(f)}`, (f) => `Bill to approve · ${text(f, "step", "")}`.trim()),
  row("approval_needed", "approvals_bills", ALL, true, (f) => `Approve: ${who(f)}`, (f) => `${amountText(f)} waits for your approval`),
  row("pay_back_submitted", "approvals_bills", ALL, false, (f) => `Pay-back: ${text(f, "person", "a pay-back")}`, (f) => `${amountText(f)} to review`),
  row("purchase_requested", "approvals_bills", ALL, false, (f) => `Request: ${who(f)}`, (f) => `${amountText(f)} requested`),
  row("monthly_report", "company", ALL, false, (f) => `Report for ${text(f, "month", "the month")}`, () => "Spend per entity and money tramp found"),
  row("large_movement", "bank_cash", ALL, false, (f) => `Large movement · ${amountText(f)}`, (f) => `${who(f)} on ${text(f, "account", "the bank")}`),
  row("balance_alert", "bank_cash", ALL, false, (f) => `Balance alert · ${text(f, "account", "account")}`, (f) => `${amountText(f)}`),
  row("budget_threshold", "personal", ALL, false, (f) => `Budget at ${text(f, "percent", "")}%`, (f) => `${text(f, "line", "a budget line")}`),
  row("missing_items_weekly", "personal", ALL, false, () => "Your missing items", (f) => `${text(f, "count", "")} items wait for a document`),
  row("reminder_missing_items", "personal", ALL, false, () => "Reminder: documents missing", (f) => `${text(f, "count", "")} items wait for a document`),
  row("reminder_pending_approval", "approvals_bills", ALL, false, () => "Reminder: approvals waiting", (f) => `${text(f, "count", "")} items wait for you`),
  row("comment", "personal", ALL, false, (f) => `Comment on ${who(f)}`, (f) => text(f, "author", "Someone") + " wrote a comment"),
  row("sign_in_alert", "security", ALL, true, () => "New sign-in", (f) => `A sign-in from ${text(f, "device", "a new device")}`),
  // svc-security-sign-in's iPhone approval request (SEC-20, ask-phone.ts): mandatory, so no choice turns it off; every
  // channel, as sign_in_alert, because the approval runs out in minutes.
  row("sign_in_request", "security", ALL, true, () => "Is it you signing in?", () => "Open tramp on your phone and tap the number your computer shows."),
  row("web_sign_in_request", "security", ["push"], true, () => "Signing in on the web?", (f) => `${text(f, "browser", "A browser")}, ${text(f, "place", "")}`.trim()),
  row("confirmation_request", "security", ["push", "email"], true, (f) => `${text(f, "tool", "An AI tool")} asks to approve`, (f) => `${who(f)} · ${amountText(f)}`),
  row("test_notice", "personal", ALL, false, () => "Test notice", () => "This channel reaches you."),
  // Kinds other parts name through the port (their own words; rule 7.2: "kinds named by other areas join the catalogue").
  // Lead's ruling of 16 Dec: ai_limit_alert is company (rules 7.2 and 7.3: finance leads, admins, accountants);
  // budget_threshold, export_ready and contract_reminder are personal, each sent to one named person (the budget's
  // owner, the export's requester, the contract's owner), and every role receives personal, so no group filter drops them.
  row("spend_limit_alert", "personal", ALL, false, (f) => `Your limit is at ${text(f, "percent", "")}%`, (f) => `${text(f, "purpose", "A spending limit")} · ${amountText(f)}`),
  row("supplier_comment", "approvals_bills", ALL, false, (f) => `${who(f)} wrote a comment`, (f) => `On ${text(f, "number", "a bill")}: answer it in tramp`),
  row("ai_limit_alert", "company", ALL, false, () => "AI cost limit reached", (f) => `${text(f, "percent", "")}% of the limit`),
  row("ai_spike", "company", ALL, false, () => "AI cost spike", (f) => `${amountText(f)}`),
  row("ai_weekly_summary", "company", ALL, false, () => "AI cost this week", (f) => `${amountText(f)}`),
  row("bill_reminder", "approvals_bills", ALL, false, (f) => `Reminder: ${who(f)}`, (f) => `${amountText(f)} waits for your approval`),
  row("close_report_ready", "company", ALL, false, () => "Reconciliation report ready", (f) => text(f, "month", "")),
  row("coding_waiting_for_spender", "personal", ALL, false, (f) => `Coding needed: ${who(f)}`, (f) => `${amountText(f)}`),
  row("expense_missing", "personal", ALL, false, (f) => `${who(f)} · ${amountText(f)}`, () => "Receipt or memo missing"),
  // svc-expenses' other kinds (its notices.ts, read on 16 Dec), each about one expense: to its spender, or, for
  // expense_not_recognised, to each finance lead (lead's ruling of 16 Dec: personal).
  row("expense_reminder", "personal", ALL, false, (f) => `Reminder: ${text(f, "missing", "documents")} missing`, () => "Add it in tramp."),
  row("expense_receipt_received", "personal", ALL, false, () => "Receipt received", (f) => (text(f, "missing", "") ? `Still missing: ${text(f, "missing", "")}` : "Nothing else is missing.")),
  row("expense_changes_requested", "personal", ALL, false, () => "Changes requested on your expense", (f) => text(f, "reason", "")),
  row("expense_repayment_requested", "personal", ALL, false, (f) => `Repayment requested · ${amountText(f)}`, (f) => text(f, "reason", "")),
  row("expense_not_recognised", "personal", ALL, false, () => "Card payment not recognised", (f) => text(f, "note", "The card holder does not recognise this payment.")),
  row("purchase_order_transferred_away", "approvals_bills", ALL, false, (f) => `Order ${text(f, "number", "")} moved`, () => "Another person now owns it"),
  row("purchase_order_transferred_to_you", "approvals_bills", ALL, false, (f) => `Order ${text(f, "number", "")} is yours`, () => "You now own this purchase order"),
  row("export_ready", "personal", ALL, false, () => "Export ready", (f) => text(f, "name", "Open it in tramp")),
  row("contract_reminder", "personal", ALL, false, (f) => `Contract: ${who(f)}`, (f) => text(f, "endsOn", "")),
  row("travel_itinerary", "personal", ALL, false, (f) => `Trip: ${text(f, "tripName", "")}`, () => "Your itinerary"),
  row("travel_booking_out_of_policy", "approvals_bills", ALL, false, (f) => `Out of policy: ${text(f, "tripName", "")}`, () => "A booking needs your review"),
  row("travel_change_out_of_policy", "approvals_bills", ALL, false, (f) => `Changed out of policy: ${text(f, "tripName", "")}`, () => "A change needs your review"),
];
const BY_KIND = new Map(KINDS.map((k) => [k.kind, k]));

export function catalogue(): readonly NoticeKind[] {
  return KINDS;
}
/** A kind that is not in the catalogue is refused with `invalid` (NOTE-02). */
export function kindOf(kind: string): NoticeKind {
  const found = BY_KIND.get(kind);
  if (found === undefined) throw new ApiFailure("invalid", `the notice kind '${kind}' is not in the catalogue`, { fields: [{ path: "/kind", problem: "unknown kind" }] });
  return found;
}
export const isChannel = (v: unknown): v is Channel => typeof v === "string" && (CHANNELS as readonly string[]).includes(v);
export const isGroup = (v: unknown): v is Group => typeof v === "string" && (GROUPS as readonly string[]).includes(v);
