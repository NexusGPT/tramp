import { personRef, sumMoney, TODO_KINDS } from "@tramp/contracts";
import type { EntitiesApi, OpenItemState, TodoItem } from "@tramp/contracts";
import type { z } from "zod";
import { type CoreDatabase, dbOf, notFound, requireEntityInScope, sessionOf } from "../core/index.js";
import { approvalState, billWarnings, type ChainApproval, type WarnedBill } from "../domain/approval/index.js";
import { chaseView, daysBetween } from "../domain/chase/index.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";
import { matchedShare, organisationPeople, waitingRows, waitingSummary, type WaitingRow } from "./summarise-entity.js";
import { homeFromProviders } from "../areas/mobile-home/usecases/home-from-providers.js";

type ForeignBill = z.infer<typeof EntitiesApi.ForeignTodoBill>;

type BillPart = Pick<Extract<TodoItem, { kind: "bill" }>, "supplier" | "billId" | "dueOn" | "stage" | "step" | "stepsTotal" | "daysToDue" | "warnings">;
const eur = (cents: number | string) => ({ cents: Number(cents), currency: "EUR" as const });
const day = (column: string) => `to_char(${column}, 'YYYY-MM-DD')`;

/** The supplier of a payment: the organisation's supplier that knows its counterparty IBAN, else the bank's name (id null). */
const MOVEMENT_SQL = `
SELECT m.id, s.id AS "supplierId", coalesce(s.name, m.counterparty) AS "supplierName", o.state, o.reminders_sent AS "remindersSent",
  ${day("o.opened_on")} AS "openedOn", ${day("o.asked_date")} AS "askedDate", ${day("o.handed_over_on")} AS "handedOverOn",
  e.chase_remind_every_days AS "remindEveryDays", e.chase_hand_over_after_days AS "handOverAfterDays",
  (SELECT (array_agg(p.rule ORDER BY p.id))[1] FROM pair p WHERE p.movement_id = m.id AND p.entity_id = m.entity_id AND p.state = 'uncertain') AS rule,
  (SELECT count(DISTINCT coalesce(p.candidate_group, p.id))::int FROM pair p WHERE p.movement_id = m.id AND p.entity_id = m.entity_id AND p.state = 'uncertain') AS candidates
FROM movement m JOIN entity e ON e.id = m.entity_id LEFT JOIN open_item o ON o.movement_id = m.id
LEFT JOIN LATERAL (SELECT s.id, s.name FROM supplier s WHERE s.organisation_id = e.organisation_id
  AND EXISTS (SELECT 1 FROM unnest(s.known_ibans) k WHERE upper(replace(k, ' ', '')) = upper(replace(m.counterparty_iban, ' ', '')))
  ORDER BY s.id LIMIT 1) s ON true
WHERE m.id = ANY($1) AND m.entity_id = ANY($2) AND e.organisation_id = $3`;
type MovementRaw = { id: string; supplierId: string | null; supplierName: string; state: OpenItemState | null; remindersSent: number | null; openedOn: string | null; askedDate: string | null; handedOverOn: string | null; remindEveryDays: number; handOverAfterDays: number; rule: string | null; candidates: number };

/** A bill with its live approvals and the organisation's bills of the same supplier (repeated_bill), one row each. */
const BILL_SQL = `
SELECT b.id, b.entity_id AS "entityId", b.supplier_id AS "supplierId", s.name AS "supplierName", s.known_ibans AS "knownIbans", b.number,
  b.total_cents AS cents, b.iban, ${day("b.due_on")} AS "dueOn", b.created_by AS "createdBy", b.created_at AS "createdAt", e.approval_threshold_cents AS threshold,
  coalesce((SELECT json_agg(json_build_object('personId', a.person_id, 'step', a.step, 'verdict', a.verdict, 'at', a.at, 'reset', a.reset))
            FROM approval a WHERE a.bill_id = b.id AND a.entity_id = b.entity_id), '[]') AS approvals,
  coalesce((SELECT json_agg(json_build_object('id', o.id, 'supplierId', o.supplier_id, 'number', o.number, 'cents', o.total_cents, 'iban', o.iban, 'createdAt', o.created_at))
            FROM bill o JOIN entity oe ON oe.id = o.entity_id WHERE o.supplier_id = b.supplier_id AND oe.organisation_id = e.organisation_id), '[]') AS others
FROM bill b JOIN entity e ON e.id = b.entity_id JOIN supplier s ON s.id = b.supplier_id
WHERE b.id = ANY($1) AND b.entity_id = ANY($2) AND e.organisation_id = $3 AND b.stage = 'to_approve'`;
type Warned = { id: string; supplierId: string; number: string; cents: number | string; iban: string; createdAt: Date | string };
type BillRaw = Warned & { entityId: string; supplierName: string; knownIbans: string[]; dueOn: string; createdBy: string | null; threshold: string; approvals: ChainApproval[]; others: Warned[] };
const warned = (b: Warned): WarnedBill => ({ id: b.id, supplierId: b.supplierId, number: b.number, total: eur(b.cents), iban: b.iban, createdAt: new Date(b.createdAt).toISOString() });

/** Row 2 of shared number 1 in a PERSON's To do: only the bills they may approve now (domain-approval youMayApprove). */
async function billsYouMayApprove(db: CoreDatabase, session: Session, billIds: string[], today: string, euroCents: Map<string, number | null>): Promise<Map<string, BillPart>> {
  if (billIds.length === 0) return new Map();
  const [bills, people] = await Promise.all([
    db.pool.query<BillRaw>(BILL_SQL, [billIds, session.entityIds, session.organisationId]),
    organisationPeople(db, session.organisationId),
  ]);
  const refOf = (id: string) => personRef(people.find((p) => p.id === id) ?? { id, name: "?" });
  const out = new Map<string, BillPart>();
  for (const b of bills.rows) {
    // the steps compare the EURO value (svc-entities' waiting row) with the threshold; a bill with no rate needs both steps
    const euro = euroCents.has(b.id) ? euroCents.get(b.id) : Number(b.cents);
    const total = eur(euro === null || euro === undefined ? Math.max(Number(b.threshold), Number(b.cents)) : euro);
    const chain = { bill: { id: b.id, entityId: b.entityId, total, stage: "to_approve" as const, createdBy: b.createdBy }, people, approvals: b.approvals, refOf };
    const state = approvalState({ ...chain, entity: { id: b.entityId, organisationId: session.organisationId, approvalThreshold: eur(b.threshold) } }, session.personId);
    if (!state.youMayApprove || state.currentStep === null) continue;
    const warnings = billWarnings(warned(b), { knownIbans: b.knownIbans }, b.others.map(warned));
    out.set(b.id, { supplier: { id: b.supplierId, name: b.supplierName }, billId: b.id, dueOn: b.dueOn, stage: "to_approve", step: state.currentStep, stepsTotal: state.stepsTotal, daysToDue: daysBetween(today, b.dueOn), warnings });
  }
  return out;
}

/** The rows of shared number 1, each made a To do item. A bill the person may not approve now is left out (row 2). */
async function itemsOf(db: CoreDatabase, session: Session, rows: WaitingRow[], names: Map<string, string>, today: string, foreign: ForeignBill[]): Promise<TodoItem[]> {
  const ids = (k: WaitingRow["kind"], f: (r: WaitingRow) => string | null) => rows.filter((r) => r.kind === k).flatMap((r) => f(r) ?? []);
  const [movements, dups, bills] = await Promise.all([
    db.pool.query<MovementRaw>(MOVEMENT_SQL, [rows.flatMap((r) => r.movementId ?? []), session.entityIds, session.organisationId]),
    db.pool.query<{ id: string; shared_fields: Array<"supplier" | "amount" | "reference" | "iban"> }>(
      `SELECT id, shared_fields FROM duplicate WHERE id = ANY($1) AND entity_id = ANY($2)`, [ids("paid_twice", (r) => r.recordId), session.entityIds]),
    billsYouMayApprove(db, session, ids("bill", (r) => r.recordId), today, new Map(rows.filter((r) => r.kind === "bill").map((r) => [r.recordId, r.leftOut ? null : r.cents]))),
  ]);
  return rows.flatMap((r): TodoItem[] => {
    const base = { entity: { id: r.entityId, name: names.get(r.entityId) ?? r.entityId }, amount: eur(r.cents) };
    if (r.kind === "bill") {
      const b = bills.get(r.recordId);
      if (!b) return [];
      // no ECB rate: not an item (never €0.00), out of every euro total, listed in foreignBills (never hidden)
      if (r.leftOut) {
        // a row that does not say its own amount: listed as unknown (null), never a made-up figure
        foreign.push({ billId: r.recordId, own: r.ownAmount ?? null, euro: null, rateDate: null });
        return [];
      }
      // a converted foreign bill: its euro value is the amount, its own amount and rate date ride beside it (BillRow's shape)
      const original = r.ownAmount !== null && r.ownAmount.currency !== "EUR" ? { original: { amount: r.ownAmount, rateDate: r.rateDate } } : {};
      return [{ ...base, kind: "bill", ...b, ...original }];
    }
    const m = movements.rows.find((x) => x.id === r.movementId);
    if (!m || r.paidOn === null) throw new Error(`To do: no movement ${r.movementId} in scope for row ${r.kind} ${r.recordId}`);
    const head = { ...base, supplier: { id: m.supplierId, name: m.supplierName } };
    if (r.kind === "paid_twice") return [{ ...head, kind: "paid_twice", duplicateId: r.recordId, secondPaidOn: r.paidOn, sharedFields: dups.rows.find((d) => d.id === r.recordId)?.shared_fields ?? [] }];
    // the pair row: the rule of its lowest pair, and its candidates (a candidate group counts once, shared number 1 row 4)
    if (r.kind === "pair") return [{ ...head, kind: "pair", pairId: r.recordId, movementId: m.id, paidOn: r.paidOn, rule: m.rule ?? "", candidateCount: Math.max(1, m.candidates) }];
    if (m.state === null || m.state === "closed" || m.openedOn === null) throw new Error(`To do: movement ${m.id} has no open item`);
    const item = { state: m.state, openedOn: m.openedOn, askedDate: m.askedDate, remindersSent: m.remindersSent ?? 0, handedOverOn: m.handedOverOn };
    const chase = chaseView({ item, rhythm: m, paidOn: r.paidOn, today, handOverTo: null });
    return [{ ...head, kind: "document", movementId: m.id, paidOn: r.paidOn, state: m.state, daysSincePayment: chase.daysSincePayment, daysLeftBeforeHandOver: chase.daysLeftBeforeHandOver }];
  });
}

/** Late = a document row in state late, or a bill past its due date (shared number 1's lateCount). */
const isLate = (i: TodoItem): boolean => (i.kind === "document" && i.state === "late") || (i.kind === "bill" && i.daysToDue < 0);
/** Most urgent first: late rows, then the kinds in card order; within a kind the oldest payment or the nearest due date. */
function urgency(i: TodoItem): number[] {
  const within = i.kind === "document" ? -i.daysSincePayment : i.kind === "bill" ? i.daysToDue : Date.parse(i.kind === "paid_twice" ? i.secondPaidOn : i.paidOn);
  return [isLate(i) ? 0 : 1, TODO_KINDS.indexOf(i.kind), within];
}
const byUrgency = (a: TodoItem, b: TodoItem): number => urgency(a).reduce((d, x, k) => d || x - (urgency(b)[k] ?? 0), 0);

/** GET /v1/todo: The work waiting on this person, with the shared numbers. Every query filters on session.entityIds. */
export async function getTodo(ctx: UseCaseContext, input: RouteInput<undefined, z.infer<typeof EntitiesApi.TodoQuery>, undefined>): Promise<z.infer<typeof EntitiesApi.TodoResponse>> {
  const session = sessionOf(ctx);
  const scope = input.query.entityId === undefined ? session.entityIds : [input.query.entityId];
  for (const id of scope) requireEntityInScope(session, id);
  const [db, today] = [dbOf(ctx), ctx.ports.clock.today()];
  // A finance lead (and a lone approver, who holds every role) also sees handed-over and reason-pending items.
  const wide = session.access.role === "finance_lead" || session.loneMode;
  const [me, entities, rows, matched] = await Promise.all([
    db.pool.query<{ id: string; name: string }>(`SELECT id, name FROM person WHERE id = $1 AND organisation_id = $2`, [session.personId, session.organisationId]),
    db.pool.query<{ id: string; name: string }>(`SELECT id, name FROM entity WHERE id = ANY($1) AND organisation_id = $2`, [session.entityIds, session.organisationId]),
    waitingRows(db, scope, wide, today),
    matchedShare(db, scope, today.slice(0, 7)),
  ]);
  const person = me.rows[0];
  if (person === undefined) throw notFound();
  const names = new Map(entities.rows.map((e) => [e.id, e.name]));
  const foreign: ForeignBill[] = [];
  const items = (await itemsOf(db, session, rows, names, today, foreign)).sort(byUrgency);
  const cardOf = (kind: TodoItem["kind"], mine = items.filter((i) => i.kind === kind)) => ({ kind, count: mine.length, total: sumMoney(mine.map((i) => i.amount)), lateCount: mine.filter(isLate).length });
  const asRow = (i: TodoItem) => ({ kind: i.kind, cents: i.amount.cents, late: isLate(i), paidOn: i.kind === "document" ? i.paidOn : null });
  const inScope = session.entityIds.filter((id) => names.has(id)).map((id) => ({ id, name: names.get(id) ?? id }));
  // Version 2 (svc-mobile-home, APP-03): the other areas' rows in NEW fields; version 1's fields above stay exactly as they were.
  const currency = (await db.pool.query<{ c: string }>(`SELECT coalesce(to_jsonb(o) ->> 'reporting_currency', 'EUR') AS c FROM organisation o WHERE o.id = $1`, [session.organisationId])).rows[0]?.c ?? "EUR";
  const home = await homeFromProviders(session, scope, currency, (msg, facts) => console.error(JSON.stringify({ level: "error", event: msg, ...facts })));
  // The new fields appear only when an area gave a row or failed: a person with no version 2 work gets version 1's answer byte for byte.
  const extra = home.unavailableKinds.length > 0 || home.areaCards.some((c) => c.count > 0) ? home : {};
  const foreignBills = foreign.length > 0 ? { foreignBills: foreign } : {};
  return { today, person: personRef(person), entities: inScope, waiting: waitingSummary(items.map(asRow)), matched, cards: TODO_KINDS.map((k) => cardOf(k)), items, ...extra, ...foreignBills };
}
