import { percentHalfUp, personRef, sumMoney } from "@tramp/contracts";
import type { BankAccount, Money, Movement, MovementsApi } from "@tramp/contracts";
import type pg from "pg";
import type { z } from "zod";
import { dbOf, sessionOf } from "../core/index.js";
import { brusselsDateTime } from "../ports/index.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";

type MovementState = z.infer<typeof MovementsApi.MovementState>;
export type Db = pg.Pool | pg.PoolClient;
export const money = (cents: unknown): Money => ({ cents: Number(cents), currency: "EUR" });
/** A timestamptz cell as the contract's instant (Europe/Brussels offset), null kept. */
export const instant = (v: unknown): string | null => (v === null || v === undefined ? null : brusselsDateTime(new Date(v as string | Date)));

/**
 * A movement's state, derived at read, never stored (MovementsApi.MovementState). Needs `m` (movement) and
 * `o` (its open item, LEFT JOIN). Consistent with shared number 2: matched + no_document_needed = the share's
 * "matched"; every other out movement is still missing its document.
 */
export const STATE_SQL = `CASE
  WHEN m.direction = 'in' THEN 'money_in'
  WHEN EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = m.id AND p.state IN ('sure','confirmed')) THEN 'matched'
  WHEN o.state = 'closed' THEN CASE WHEN o.closed_by = 'reason' THEN 'no_document_needed' ELSE 'matched' END
  WHEN EXISTS (SELECT 1 FROM duplicate d WHERE d.second_movement_id = m.id AND (d.verdict IS NULL OR d.verdict = 'double_payment')) THEN 'paid_twice'
  WHEN EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = m.id AND p.state = 'uncertain') THEN 'uncertain'
  WHEN o.state IS NOT NULL THEN o.state
  ELSE 'waiting' END`;

const COLUMNS = `m.id, m.entity_id, e.name AS entity_name, e.bank_accounts, m.bank_account_iban, to_char(m.date, 'YYYY-MM-DD') AS date,
  m.direction, m.amount_cents, m.counterparty, m.counterparty_iban, m.reference, ${STATE_SQL} AS state`;
const FROM = `FROM movement m JOIN entity e ON e.id = m.entity_id LEFT JOIN open_item o ON o.movement_id = m.id`;

/** A movement as the use cases read it: the stored record's fields, its entity's name and accounts, its derived state. */
export type MovementRecord = Pick<Movement, "id" | "entityId" | "bankAccountIban" | "date" | "direction" | "amount" | "counterparty" | "counterpartyIban" | "reference"> & {
  entityName: string;
  bankAccounts: BankAccount[];
  state: MovementState;
};
type Row = Record<string, unknown>;
const toRecord = (r: Row): MovementRecord => ({
  id: String(r.id), entityId: String(r.entity_id), entityName: String(r.entity_name), bankAccounts: r.bank_accounts as BankAccount[],
  bankAccountIban: String(r.bank_account_iban), date: String(r.date), direction: r.direction as "out" | "in", amount: money(r.amount_cents),
  counterparty: String(r.counterparty), counterpartyIban: (r.counterparty_iban as string | null) ?? null, reference: (r.reference as string | null) ?? null,
  state: r.state as MovementState,
});

/** One movement inside the caller's scope (filtered in the query), or not_found. `lock` takes the row for the write. */
export async function loadMovement(q: Db, session: Session, movementId: string, lock = false): Promise<MovementRecord | null> {
  const r = await q.query(`SELECT ${COLUMNS} ${FROM} WHERE m.id = $1 AND m.entity_id = ANY($2::text[])${lock ? " FOR UPDATE OF m" : ""}`, [movementId, session.entityIds]);
  return r.rows[0] ? toRecord(r.rows[0] as Row) : null;
}

function monthBounds(month: string): [string, string] {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return [`${month}-01`, `${next}-01`];
}

/** Shared number 2, the matched share of one month: the contract's query, verbatim (docs/CONTRACT.md "### 2"). */
async function matchedShare(q: Db, entityIds: string[], month: string) {
  const [from, to] = monthBounds(month);
  const r = await q.query<{ total: string; matched: string }>(
    `SELECT count(*) AS total,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = m.id AND p.state IN ('sure','confirmed'))
                           OR EXISTS (SELECT 1 FROM open_item o WHERE o.movement_id = m.id AND o.state = 'closed')) AS matched
     FROM movement m WHERE m.entity_id = ANY($1) AND m.direction = 'out' AND m.date >= $2 AND m.date < $3`,
    [entityIds, from, to],
  );
  const total = Number(r.rows[0]?.total ?? 0);
  const matched = Number(r.rows[0]?.matched ?? 0);
  return { month, matched, total, percent: percentHalfUp(matched, total) };
}

const CLOSED: readonly MovementState[] = ["matched", "no_document_needed", "money_in"];

/** GET /v1/movements: Movements of a month with their state (Matched). */
export async function listMovements(ctx: UseCaseContext, input: RouteInput<undefined, z.infer<typeof MovementsApi.ListMovementsQuery>, undefined>): Promise<z.infer<typeof MovementsApi.ListMovementsResponse>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const month = input.query.month ?? ctx.ports.clock.today().slice(0, 7);
  const scope = input.query.entityId === undefined ? session.entityIds : session.entityIds.filter((id) => id === input.query.entityId);
  const [from, to] = monthBounds(month);
  const rows = (
    await db.pool.query(
      `SELECT ${COLUMNS}, mp.source AS match_source, mp.invoice_number, pp.id AS matched_by_id, pp.name AS matched_by_name, o.asked_date::text AS asked_date, o.reminders_sent
       ${FROM}
       LEFT JOIN LATERAL (SELECT d.source, p.confirmed_by, d.read->>'invoiceNumber' AS invoice_number FROM pair p JOIN document d ON d.id = p.document_id
                          WHERE p.movement_id = m.id AND p.state IN ('sure','confirmed') ORDER BY p.created_at, p.id LIMIT 1) mp ON true
       LEFT JOIN person pp ON pp.id = mp.confirmed_by AND pp.organisation_id = $4
       WHERE m.entity_id = ANY($1::text[]) AND m.date >= $2 AND m.date < $3 ORDER BY m.date DESC, m.time DESC NULLS LAST, m.id DESC`,
      [scope, from, to, session.organisationId],
    )
  ).rows as Row[];
  const all = rows.map((r) => {
    const mv = toRecord(r);
    return {
      movementId: mv.id, entity: { id: mv.entityId, name: mv.entityName }, date: mv.date, counterparty: mv.counterparty, amount: mv.amount,
      direction: mv.direction, state: mv.state, matchSource: (r.match_source as "photo" | "mailbox" | "upload" | null) ?? null,
      matchedBy: r.matched_by_id ? personRef({ id: String(r.matched_by_id), name: String(r.matched_by_name) }) : null,
      documentLabel: r.invoice_number ? `Invoice ${String(r.invoice_number)}` : null,
      askedDate: (r.asked_date as string | null) ?? null, remindersSent: Number(r.reminders_sent ?? 0),
    };
  });
  const missing = new Map<string, Money[]>();
  for (const row of [...all].reverse()) {
    if (row.direction === "out" && !CLOSED.includes(row.state)) missing.set(row.date, [...(missing.get(row.date) ?? []), row.amount]);
  }
  // one entity covered (filtered, or a one-entity scope) names it; a list over several entities answers null
  const only = scope.length === 1 ? ((await db.pool.query<{ id: string; name: string }>(`SELECT id, name FROM entity WHERE id = ANY($1::text[])`, [scope])).rows[0] ?? null) : null;
  return {
    month,
    entity: only,
    matched: await matchedShare(db.pool, scope, month),
    missingDays: [...missing.entries()].map(([date, amounts]) => ({ date, total: sumMoney(amounts) })),
    items: input.query.state === undefined ? all : all.filter((r) => r.state === input.query.state),
  };
}
