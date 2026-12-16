/**
 * Home (mobile-app.md 4.2, I1): the rows every owner area gives for one person, merged into four cards in a fixed
 * order. Home only merges, counts and orders: each owner part answers which items of its kind wait on whom, and
 * Home never recomputes an owner's number (section 7). Pure: the rows come in, the cards go out.
 */
export type Card = "waiting" | "to_approve" | "mine_to_complete" | "tasks";
/** TODO_CARD_ORDER (mobile-app.md section 7). */
export const TODO_CARD_ORDER: readonly Card[] = ["waiting", "to_approve", "mine_to_complete", "tasks"];

const WAITING = ["document", "bill", "paid_twice", "pair"];
/** Kinds shown under To approve as `approval` (4.2 rows 5 to 10, 33). */
const AS_APPROVAL = ["approval", "trip_request_to_approve", "budget_owner_step", "limit_increase", "cash_transfer_to_approve", "supplier_change", "trip_out_of_policy"];
const MINE = ["expense", "pay_back", "coding_fields_needed", "limit_choice", "trip_document_missing", "trip_allowance_to_claim", "ai_spike_answer"];

export interface Money { cents: number; currency: string }
export interface HomeRow {
  kind: string;
  ownerArea: string;
  /** The person this row waits on: the owner's answer. */
  forPersonId: string;
  /** The person whose own item this is (the spender, the requester), when there is one. */
  subjectOwnerPersonId: string | null;
  subjectType: string;
  subjectId: string;
  title: string;
  amount: Money | null;
  dueOn: string | null;
  late: boolean;
  /** purchase_request only: sent back to the requester, so it is theirs to complete. */
  sentBack?: boolean;
}
export interface HomeCard { card: Card; count: number; total: Money | null; rows: HomeRow[] }
export interface Home { cards: HomeCard[]; unavailableKinds: string[] }

/** The card of one row, by its kind (4.2); an unknown kind goes to Tasks with a count only. */
export function cardOf(row: Pick<HomeRow, "kind" | "sentBack">): Card {
  if (WAITING.includes(row.kind)) return "waiting";
  if (AS_APPROVAL.includes(row.kind)) return "to_approve";
  if (row.kind === "purchase_request") return row.sentBack ? "mine_to_complete" : "to_approve";
  return MINE.includes(row.kind) ? "mine_to_complete" : "tasks";
}

const keyOf = (r: HomeRow) => `${r.subjectType}:${r.subjectId}`;

/**
 * Merges the owners' rows for one viewer:
 * - only rows that wait on the viewer (a provider's slip never shows another person's item);
 * - never an approval of the viewer's own item (approvals.md: no one approves their own; APP-04);
 * - a subject given twice shows once, under `approval` when one of its rows is an approval (4.2);
 * - To approve and Mine to complete total the rows in the reporting currency; Waiting and Tasks count only.
 */
export function mergeHome(input: { viewerId: string; reportingCurrency: string; rows: readonly HomeRow[]; unavailableKinds?: readonly string[] }): Home {
  const mine = input.rows.filter((r) => r.forPersonId === input.viewerId && !(cardOf(r) === "to_approve" && r.subjectOwnerPersonId === input.viewerId));
  const bySubject = new Map<string, HomeRow>();
  for (const r of mine) {
    const seen = bySubject.get(keyOf(r));
    if (seen === undefined || (cardOf(r) === "to_approve" && cardOf(seen) !== "to_approve")) bySubject.set(keyOf(r), r);
  }
  const cards = TODO_CARD_ORDER.map((card): HomeCard => {
    const rows = [...bySubject.values()].filter((r) => cardOf(r) === card).sort((a, b) => Number(b.late) - Number(a.late) || (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999"));
    const totalled = card === "to_approve" || card === "mine_to_complete";
    const cents = rows.reduce((s, r) => s + (r.amount && r.amount.currency === input.reportingCurrency ? r.amount.cents : 0), 0);
    return { card, count: rows.length, total: totalled ? { cents, currency: input.reportingCurrency } : null, rows };
  });
  return { cards, unavailableKinds: [...(input.unavailableKinds ?? [])].sort() };
}
