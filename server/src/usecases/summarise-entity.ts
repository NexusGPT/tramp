import { entitiesInScope, percentHalfUp, personRef, sumMoney } from "@tramp/contracts";
import type { Access, EntitiesApi, MatchedShare, PersonStatus, WaitingSummary } from "@tramp/contracts";
import type { z } from "zod";
import { hasColumn } from "../areas/entities/columns.js";
import { thresholdTotal } from "../domain/approval/steps.js";
import { accessOf, dbOf, notFound, requireEntityInScope, sessionOf } from "../core/index.js";
import type { CoreDatabase } from "../core/index.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";

type EntitySummary = z.infer<typeof EntitiesApi.EntitySummary>;
export type WaitingKind = "document" | "bill" | "paid_twice" | "pair";
/**
 * One row of shared number 1. recordId: movement (document), duplicate, lowest pair, bill. movementId: null for a bill.
 * cents are euro cents: a foreign amount converted at the ECB rate of its date (the bill's date, the payment's date);
 * ownAmount keeps a foreign amount as it is, rateDate the date of the ECB rate that converted it (both null in euros);
 * leftOut marks one with no rate: cents 0, out of every euro sum, rateDate null. list-todo fills a bill item's
 * `original` from ownAmount and rateDate, as BillRow.original does.
 */
export interface WaitingRow {
  kind: WaitingKind; entityId: string; recordId: string; movementId: string | null; cents: number; late: boolean; paidOn: string | null;
  ownAmount: { cents: number; currency: string } | null; rateDate: string | null; leftOut: boolean;
}

/**
 * Shared number 1 (docs/CONTRACT.md "## Shared numbers" 1): the contract's ONE query, rows unchanged. Two columns
 * are added beside it: movement_id (for the To do details) and the bill's late flag, which the definition gives
 * ("bill rows past their due date") where the contract's text writes false. Every branch filters on $1 = scope.
 * A duplicate across two companies (multi-entity.md 5.6) is the caller's only when BOTH companies are in scope
 * (spec 6): its paid-twice row needs both, and with one of the two the second payment stays an ordinary document row.
 * `second` is duplicate.second_entity_id, or NULL on a database before 0004 (version 1's tests).
 */
const waitingSql = (second: string): string => `
SELECT 'document' AS kind, o.entity_id, m.id AS record_id, m.id AS movement_id, m.amount_cents AS cents, (o.state = 'late') AS late, m.date AS paid_on,
  m.amount_currency AS currency, m.date AS money_on
FROM open_item o JOIN movement m ON m.id = o.movement_id
WHERE o.entity_id = ANY($1)
  AND (o.state IN ('waiting','late') OR ($2 AND o.state IN ('handed_over','reason_pending')))
  AND NOT EXISTS (SELECT 1 FROM duplicate d WHERE d.verdict IS NULL AND d.second_movement_id = o.movement_id
                    AND d.entity_id = ANY($1) AND (${second} IS NULL OR ${second} = ANY($1)))
  AND NOT EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = o.movement_id AND p.state = 'uncertain')
UNION ALL
SELECT 'paid_twice', d.entity_id, d.id, m.id, m.amount_cents, false, m.date, m.amount_currency, m.date
FROM duplicate d JOIN movement m ON m.id = d.second_movement_id
WHERE d.entity_id = ANY($1) AND (${second} IS NULL OR ${second} = ANY($1)) AND d.verdict IS NULL
UNION ALL
SELECT 'pair', m.entity_id, min(p.id), m.id, m.amount_cents, false, m.date, m.amount_currency, m.date
FROM pair p JOIN movement m ON m.id = p.movement_id
WHERE m.entity_id = ANY($1) AND p.state = 'uncertain'
GROUP BY m.id, m.entity_id, m.amount_cents, m.date, m.amount_currency
UNION ALL
SELECT 'bill', b.entity_id, b.id, NULL, b.total_cents, (b.due_on < $3::date), NULL, b.total_currency, coalesce(b.issued_on, b.due_on)
FROM bill b
WHERE b.entity_id = ANY($1) AND b.stage = 'to_approve'`;

/** wide = handed-over and reason-pending items count too (a finance lead, an entity row, a Group row). */
export async function waitingRows(db: CoreDatabase, entityIds: string[], wide: boolean, today: string): Promise<WaitingRow[]> {
  // A date column would come back as a JS Date at local midnight: read it as text.
  const second = (await hasColumn(db.pool, "duplicate", "second_entity_id")) ? "d.second_entity_id" : "NULL::text";
  const sql = `SELECT kind, entity_id, record_id, movement_id, cents, late, to_char(paid_on, 'YYYY-MM-DD') AS paid_on, currency,
    to_char(money_on, 'YYYY-MM-DD') AS money_on FROM (${waitingSql(second)}) w`;
  type Raw = { kind: WaitingKind; entity_id: string; record_id: string; movement_id: string | null; cents: string; late: boolean; paid_on: string | null; currency: string; money_on: string | null };
  const rows = (await db.pool.query<Raw>(sql, [entityIds, wide, today])).rows;
  return Promise.all(rows.map(async (r) => {
    const base = { kind: r.kind, entityId: r.entity_id, recordId: r.record_id, movementId: r.movement_id, late: r.late, paidOn: r.paid_on };
    if (r.currency === "EUR") return { ...base, cents: Number(r.cents), ownAmount: null, rateDate: null, leftOut: false };
    // docs/CORE-SEAMS-V2.md "A foreign bill on version 1 screens": converted at the ECB rate of its date, else left out
    const own = { cents: Number(r.cents), currency: r.currency };
    const euro = await thresholdTotal({ total: own, issuedOn: r.money_on }, "EUR");
    return euro.total.currency === "EUR"
      ? { ...base, cents: euro.total.cents, ownAmount: own, rateDate: euro.rateDate, leftOut: false }
      : { ...base, cents: 0, ownAmount: own, rateDate: null, leftOut: true };
  }));
}

/**
 * count = rows · total = sumMoney of the euro cents (a left-out row adds 0) · lateCount = late rows · oldestPaidOn =
 * earliest payment of a document row · leftOutCount = rows with no rate, only when there is one (additive field).
 */
export function waitingSummary(rows: ReadonlyArray<Pick<WaitingRow, "kind" | "cents" | "late" | "paidOn"> & { leftOut?: boolean }>): WaitingSummary {
  const paid = rows.filter((r) => r.kind === "document" && r.paidOn !== null).map((r) => r.paidOn as string).sort();
  const total = sumMoney(rows.map((r) => ({ cents: r.leftOut === true ? 0 : r.cents, currency: "EUR" })));
  const leftOutCount = rows.filter((r) => r.leftOut === true).length;
  return { count: rows.length, total, lateCount: rows.filter((r) => r.late).length, oldestPaidOn: paid[0] ?? null, ...(leftOutCount > 0 ? { leftOutCount } : {}) };
}

/** Shared number 2 (docs/CONTRACT.md "## Shared numbers" 2), the contract's query, for a month YYYY-MM. */
export async function matchedShare(db: CoreDatabase, entityIds: string[], month: string): Promise<MatchedShare> {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const sql = `SELECT count(*) AS total,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = m.id AND p.state IN ('sure','confirmed'))
                           OR EXISTS (SELECT 1 FROM open_item o WHERE o.movement_id = m.id AND o.state = 'closed')) AS matched
       FROM movement m WHERE m.entity_id = ANY($1) AND m.direction = 'out' AND m.date >= $2 AND m.date < $3`;
  const r = (await db.pool.query<{ total: string; matched: string }>(sql, [entityIds, `${month}-01`, next])).rows[0];
  const matched = Number(r?.matched ?? 0);
  const total = Number(r?.total ?? 0);
  return { month, matched, total, percent: percentHalfUp(matched, total) };
}

export interface OrgPerson { id: string; organisationId: string; name: string; status: PersonStatus; access: Access; jobTitle: string | null }

/** Every person of the caller's organisation (invited and removed included), with the contract's Access. */
export async function organisationPeople(db: CoreDatabase, organisationId: string): Promise<OrgPerson[]> {
  type Raw = { id: string; name: string; status: PersonStatus; role: Access["role"]; whole_organisation: boolean; job_title: string | null; links: string[] };
  const rows = await db.pool.query<Raw>(
    `SELECT p.id, p.name, p.status, p.role, p.whole_organisation, p.job_title,
            coalesce(array_agg(l.entity_id ORDER BY l.entity_id) FILTER (WHERE l.entity_id IS NOT NULL), '{}') AS links
     FROM person p LEFT JOIN person_entity l ON l.person_id = p.id AND l.organisation_id = p.organisation_id
     WHERE p.organisation_id = $1 GROUP BY p.id ORDER BY p.name, p.id`, [organisationId]);
  return rows.rows.map((r) => ({ id: r.id, organisationId, name: r.name, status: r.status, access: accessOf(r, r.links), jobTitle: r.job_title }));
}

const ALERT_RANK = { expired: 0, not_connected: 1, ends_soon: 2 } as const;
type Alert = NonNullable<EntitySummary["connectionAlert"]>;

/** One summary per entity id, in the order given. entityIds MUST be ids of session.entityIds. */
export async function entitySummaries(db: CoreDatabase, session: Session, entityIds: string[], month: string, today: string): Promise<EntitySummary[]> {
  const [names, rows, people, links] = await Promise.all([
    db.pool.query<{ id: string; name: string }>(`SELECT id, name FROM entity WHERE id = ANY($1) AND organisation_id = $2`, [entityIds, session.organisationId]),
    waitingRows(db, entityIds, true, today),
    organisationPeople(db, session.organisationId),
    db.pool.query<{ entity_id: string; kind: Alert["kind"]; state: keyof typeof ALERT_RANK; on: string | null }>(
      `SELECT entity_id, kind, state, to_char(access_ends_on, 'YYYY-MM-DD') AS on FROM connection
       WHERE entity_id = ANY($1) AND state IN ('expired','not_connected','ends_soon')`, [entityIds]),
  ]);
  const shares = await Promise.all(entityIds.map((id) => matchedShare(db, [id], month)));
  return entityIds.map((id, i) => {
    const name = names.rows.find((n) => n.id === id)?.name;
    if (name === undefined) throw new Error(`entitySummaries: entity ${id} is not in organisation ${session.organisationId}`);
    const mine = rows.filter((r) => r.entityId === id);
    // The worst link: expired, then not connected, then ends soon; the nearest end date first; bank before mailbox.
    const worst = links.rows.filter((c) => c.entity_id === id).sort((a, b) => ALERT_RANK[a.state] - ALERT_RANK[b.state] || (a.on ?? "9").localeCompare(b.on ?? "9") || a.kind.localeCompare(b.kind))[0];
    const members = people.filter((p) => p.status !== "removed" && p.access.role === "member" && entitiesInScope(p, [{ id, organisationId: session.organisationId }]).length === 1);
    const count = (kind: WaitingKind) => mine.filter((r) => r.kind === kind).length;
    const connectionAlert = worst ? { kind: worst.kind, state: worst.state, on: worst.on } : null;
    return { entity: { id, name }, month, waiting: waitingSummary(mine), matched: shares[i] as MatchedShare, paidTwiceCount: count("paid_twice"), billsWaitingCount: count("bill"), people: members.map((p) => personRef(p)), connectionAlert };
  });
}

/** GET /v1/entities/{entityId}/summary: One entity's counts for a month. Scope is proven by server-core before this runs. */
export async function getEntitySummary(ctx: UseCaseContext, input: RouteInput<z.infer<typeof EntitiesApi.EntityParams>, z.infer<typeof EntitiesApi.MonthQuery>, undefined>): Promise<EntitySummary> {
  const session = sessionOf(ctx);
  requireEntityInScope(session, input.params.entityId);
  const today = ctx.ports.clock.today();
  const [summary] = await entitySummaries(dbOf(ctx), session, [input.params.entityId], input.query.month ?? today.slice(0, 7), today);
  if (summary === undefined) throw notFound();
  return summary;
}
