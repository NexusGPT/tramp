import type { Session } from "../../ports/index.js";
import { notFound } from "../../core/index.js";
import type { Db } from "./db.js";
import { visibleArgs, visibleSql } from "./db.js";

/** One expense with the facts of its movement: what every use case of this area reads. */
export interface ExpenseFacts {
  id: string;
  organisationId: string;
  /** The movement's entity: the scope of the expense. */
  entityId: string;
  movementId: string;
  spenderPersonId: string;
  bankCardId: string | null;
  spendLimitId: string | null;
  budgetLineId: string | null;
  memo: string | null;
  memoSource: "person" | "rule" | "ai" | "recurring" | null;
  state: "to_complete" | "submitted" | "approved" | "changes_requested" | "repayment_requested" | "rejected" | "closed";
  verdict: "ok" | "needs_review" | "out_of_policy" | null;
  clearedByAi: boolean;
  submittedAt: string | null;
  syncedAt: string | null;
  changedAfterSync: boolean;
  date: string;
  amountCents: number;
  /** The account's currency: the payment's amount is in it (never assumed to be euros). */
  amountCurrency: string;
  counterparty: string;
  reference: string | null;
  bankAccountIban: string;
  /** The payment's own amount when the card paid in another currency (the bank's original amount), else null. */
  originalCents: number | null;
  originalCurrency: string | null;
}

/** An instant column as ISO 8601 in UTC (`…Z`), which the contract's IsoDateTime accepts. */
export const instant = (col: string): string => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

export const FACTS_SELECT = `SELECT e.id, e.organisation_id AS "organisationId", m.entity_id AS "entityId", e.movement_id AS "movementId",
  e.spender_person_id AS "spenderPersonId", e.bank_card_id AS "bankCardId", e.spend_limit_id AS "spendLimitId",
  e.budget_line_id AS "budgetLineId", e.memo, e.memo_source AS "memoSource", e.state, e.verdict, e.cleared_by_ai AS "clearedByAi",
  ${instant("e.submitted_at")} AS "submittedAt", ${instant("e.synced_at")} AS "syncedAt",
  e.changed_after_sync AS "changedAfterSync", to_char(m.date, 'YYYY-MM-DD') AS date, m.amount_cents::int AS "amountCents", m.amount_currency AS "amountCurrency",
  m.counterparty, m.reference, m.bank_account_iban AS "bankAccountIban",
  m.original_amount_cents::int AS "originalCents", m.original_amount_currency AS "originalCurrency"
  FROM expense e JOIN movement m ON m.id = e.movement_id`;

/** The expense if the session may read it, else null (missing and out of scope are one answer). */
export async function findExpense(db: Db, session: Session, id: string, forUpdate = false): Promise<ExpenseFacts | null> {
  const lock = forUpdate ? " FOR UPDATE OF e" : "";
  const r = await db.query<ExpenseFacts>(`${FACTS_SELECT} WHERE e.id = $5 AND ${visibleSql({ org: 1, entities: 2, me: 3, all: 4 })}${lock}`, [...visibleArgs(session), id]);
  return r.rows[0] ?? null;
}

/** As findExpense, and `not_found` when absent. `forUpdate` locks the expense row inside a transaction. */
export async function loadExpense(db: Db, session: Session, id: string, forUpdate = false): Promise<ExpenseFacts> {
  const lock = forUpdate ? " FOR UPDATE OF e" : "";
  const r = await db.query<ExpenseFacts>(`${FACTS_SELECT} WHERE e.id = $5 AND ${visibleSql({ org: 1, entities: 2, me: 3, all: 4 })}${lock}`, [...visibleArgs(session), id]);
  const row = r.rows[0];
  if (row === undefined) throw notFound();
  return row;
}

/** Expenses of one organisation by id, for the scheduled runs (no session: the caller scopes by organisation). */
export async function factsByIds(db: Db, organisationId: string, ids: readonly string[]): Promise<ExpenseFacts[]> {
  if (ids.length === 0) return [];
  const r = await db.query<ExpenseFacts>(`${FACTS_SELECT} WHERE e.organisation_id = $1 AND e.id = ANY($2::text[]) ORDER BY e.id`, [organisationId, [...ids]]);
  return r.rows;
}

/**
 * Every id a bulk call names must be an expense the caller may read, else the WHOLE call answers not_found and writes
 * nothing (one answer for missing, another organisation's, another company's and another person's).
 */
export async function requireVisible(db: Db, session: Session, ids: readonly string[]): Promise<void> {
  const unique = [...new Set(ids)];
  const r = await db.query<{ id: string }>(`SELECT e.id FROM expense e JOIN movement m ON m.id = e.movement_id WHERE e.id = ANY($5::text[]) AND ${visibleSql({ org: 1, entities: 2, me: 3, all: 4 })}`, [...visibleArgs(session), unique]);
  if (r.rows.length !== unique.length) throw notFound();
}
