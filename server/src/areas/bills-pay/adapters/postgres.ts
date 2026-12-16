import { V2 } from "@tramp/contracts";
import type pg from "pg";
import { newId, notFound } from "../../../core/index.js";
import { v2Id } from "../ids.js";
import { ApiFailure, brusselsDateTime } from "../../../ports/index.js";
import type { Session } from "../../../ports/index.js";
import { LIVE_ORDER_STATES, RELEASE_SENT_ACTION, RELEASE_SUBJECT } from "../constants.js";

/**
 * The stores of paying bills in Postgres: payment_order (with its v2 columns), payment_order_bill, payment_batch,
 * supplier_credit, credit_use, outside_fee_payment, and the reads of bill, supplier, entity and approval_policy they
 * need. Every read is scoped by the session's organisation and entities, never by a request field.
 */
export type Db = Pick<pg.PoolClient, "query">;

export interface BillForPay {
  id: string;
  entityId: string;
  organisationId: string;
  entityName: string;
  mailbox: string | null;
  number: string;
  totalCents: number;
  currency: string;
  iban: string;
  reference: string;
  stage: string;
  supplierId: string;
  supplierName: string;
  supplierEmail: string | null;
  /**
   * The account the order leaves from (ENT-HR-04): when the entity has paying accounts (setPayingAccounts,
   * {currency: iban}), the one of the bill's currency, null when it has none for it; else version 1's first account.
   */
  fromIban: string | null;
  /** True when the entity has paying accounts: a null fromIban then means "none for this currency". */
  byCurrency: boolean;
  held: boolean;
  supplierStatus: string;
  paidElsewhere: boolean;
}

/** The bills named, in the session's scope, optionally locked; a missing or out-of-scope id answers 404. */
export async function billsForPay(db: Db, s: Pick<Session, "entityIds" | "organisationId">, billIds: readonly string[], opts: { lock: boolean }): Promise<BillForPay[]> {
  const ids = [...new Set(billIds)];
  const found = await db.query(
    `SELECT b.id, b.entity_id, e.organisation_id, e.name AS entity_name, e.mailbox, b.number, b.total_cents, b.total_currency,
            b.iban, COALESCE(b.reference, b.number) AS reference, b.stage, b.supplier_id, s.name AS supplier_name, s.email AS supplier_email,
            CASE WHEN e.paying_accounts IS NOT NULL THEN e.paying_accounts ->> b.total_currency ELSE e.bank_accounts -> 0 ->> 'iban' END AS from_iban,
            (e.paying_accounts IS NOT NULL) AS by_currency, b.held, s.status AS supplier_status, (b.paid_elsewhere_at IS NOT NULL) AS paid_elsewhere
     FROM bill b JOIN supplier s ON s.id = b.supplier_id JOIN entity e ON e.id = b.entity_id
     WHERE b.id = ANY($1::text[]) AND b.entity_id = ANY($2::text[]) AND e.organisation_id = $3
     ORDER BY b.id ${opts.lock ? "FOR UPDATE OF b" : ""}`,
    [ids, s.entityIds, s.organisationId],
  );
  if (found.rowCount !== ids.length) throw notFound();
  return found.rows.map((r) => ({
    id: r.id, entityId: r.entity_id, organisationId: r.organisation_id, entityName: r.entity_name, mailbox: r.mailbox, number: r.number,
    totalCents: Number(r.total_cents), currency: r.total_currency, iban: r.iban, reference: r.reference, stage: r.stage,
    supplierId: r.supplier_id, supplierName: r.supplier_name, supplierEmail: r.supplier_email, fromIban: r.from_iban, byCurrency: r.by_currency === true,
    held: r.held === true, supplierStatus: String(r.supplier_status ?? "active"), paidElsewhere: r.paid_elsewhere === true,
  }));
}

/** Version 1's rule (C9): a bill is paid only at stage to_pay with a live approval and no live rejection. */
export async function approvalsGiven(db: Db, billId: string, entityIds: readonly string[]): Promise<boolean> {
  const live = await db.query<{ verdict: string }>("SELECT verdict FROM approval WHERE bill_id = $1 AND entity_id = ANY($2::text[]) AND reset = false", [billId, entityIds]);
  return live.rows.some((a) => a.verdict === "approved") && !live.rows.some((a) => a.verdict === "rejected");
}

/** What the live orders of a bill hold now (its link rows; a version 1 order without one counts its whole amount). */
export async function liveOrdersOf(db: Db, billId: string): Promise<number> {
  const r = await db.query<{ s: string }>(
    `SELECT COALESCE(SUM(COALESCE(pob.amount_cents, po.amount_cents)), 0)::bigint AS s
     FROM payment_order po LEFT JOIN payment_order_bill pob ON pob.payment_order_id = po.id AND pob.bill_id = $1
     WHERE po.state = ANY($2::text[])
       AND (pob.bill_id = $1 OR (po.bill_id = $1 AND NOT EXISTS (SELECT 1 FROM payment_order_bill x WHERE x.payment_order_id = po.id)))`,
    [billId, LIVE_ORDER_STATES],
  );
  return Number(r.rows[0]?.s ?? 0);
}

/** bill-pay.md:399 amount_to_pay: total minus the supplier credits applied to it (retainage and withholding: not stored yet). */
export async function amountToPayOf(db: Db, bill: Pick<BillForPay, "id" | "totalCents">): Promise<number> {
  const r = await db.query<{ s: string }>("SELECT COALESCE(SUM(amount_cents), 0)::bigint AS s FROM credit_use WHERE bill_id = $1", [bill.id]);
  return bill.totalCents - Number(r.rows[0]?.s ?? 0);
}

/** BILL-51: a published payment_release policy covers this entity (its own, or one without an entity). */
export async function releaseStepOn(db: Db, organisationId: string, entityId: string): Promise<boolean> {
  // a database before migration 0003 has no policy store: no policy can exist there, so no release step applies
  const store = await db.query<{ has: boolean }>("SELECT to_regclass('approval_policy') IS NOT NULL AND to_regclass('approval_policy_version') IS NOT NULL AS has");
  if (store.rows[0]?.has !== true) return false;
  const r = await db.query(
    `SELECT 1 FROM approval_policy p JOIN approval_policy_version v ON v.id = p.current_version_id
     WHERE p.organisation_id = $1 AND p.subject_type = $3 AND (p.entity_id = $2 OR p.entity_id IS NULL) AND v.state = 'published' LIMIT 1`,
    [organisationId, entityId, RELEASE_SUBJECT],
  );
  return (r.rowCount ?? 0) > 0;
}

// ------------------------------------------------------------------ payment orders

export interface OrderRow {
  id: string;
  entityId: string;
  billId: string | null;
  subjectType: string;
  subjectId: string | null;
  batchId: string | null;
  partIndex: number | null;
  fromIban: string;
  toIban: string;
  reference: string;
  amount: { cents: number; currency: string };
  state: string;
  releaseState: string;
  requestedDate: string | null;
  instant: boolean;
  bankLink: string | null;
  movementId: string | null;
  failureCode: string | null;
  failureText: string | null;
  replacesId: string | null;
  tellSupplier: boolean;
  createdBy: string | null;
  createdAt: string;
}

const ORDER_COLUMNS = `id, entity_id, bill_id, subject_type, subject_id, batch_id, part_index, from_iban, to_iban, reference, amount_cents,
  amount_currency, state, release_state, to_char(requested_date, 'YYYY-MM-DD') AS requested_date, instant, bank_link, movement_id,
  failure_code, failure_text, replaces_id, tell_supplier, created_by, created_at`;

function orderOfRow(r: Record<string, unknown>): OrderRow {
  const at = r.created_at instanceof Date ? r.created_at : new Date(String(r.created_at));
  return {
    id: String(r.id), entityId: String(r.entity_id), billId: (r.bill_id as string | null) ?? null, subjectType: String(r.subject_type),
    subjectId: (r.subject_id as string | null) ?? null, batchId: (r.batch_id as string | null) ?? null,
    partIndex: r.part_index === null || r.part_index === undefined ? null : Number(r.part_index),
    fromIban: String(r.from_iban), toIban: String(r.to_iban), reference: String(r.reference),
    amount: { cents: Number(r.amount_cents), currency: String(r.amount_currency) }, state: String(r.state), releaseState: String(r.release_state),
    requestedDate: (r.requested_date as string | null) ?? null, instant: r.instant === true, bankLink: (r.bank_link as string | null) ?? null,
    movementId: (r.movement_id as string | null) ?? null, failureCode: (r.failure_code as string | null) ?? null, failureText: (r.failure_text as string | null) ?? null,
    replacesId: (r.replaces_id as string | null) ?? null, tellSupplier: r.tell_supplier === true, createdBy: (r.created_by as string | null) ?? null,
    createdAt: brusselsDateTime(at),
  };
}

/** Orders by id, in the session's entities; `lock` takes their rows. */
export async function ordersByIds(db: Db, s: Session, ids: readonly string[], lock = false): Promise<OrderRow[]> {
  const r = await db.query(`SELECT ${ORDER_COLUMNS} FROM payment_order WHERE id = ANY($1::text[]) AND entity_id = ANY($2::text[]) ORDER BY id ${lock ? "FOR UPDATE" : ""}`, [
    [...new Set(ids)],
    s.entityIds,
  ]);
  return r.rows.map(orderOfRow);
}

/** One order by id with no session (the release decision and the daily job act for no person). */
export async function orderById(db: Db, id: string, lock = false): Promise<OrderRow | null> {
  const r = await db.query(`SELECT ${ORDER_COLUMNS} FROM payment_order WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`, [id]);
  return r.rows[0] === undefined ? null : orderOfRow(r.rows[0]);
}

export async function ordersOfBatch(db: Db, batchId: string): Promise<OrderRow[]> {
  const r = await db.query(`SELECT ${ORDER_COLUMNS} FROM payment_order WHERE batch_id = $1 ORDER BY created_at, id`, [batchId]);
  return r.rows.map(orderOfRow);
}

/** The order rows a run or a retry still owes the bank on or before `today` (state prepared, no waiting release). */
export async function preparedDue(db: Db, today: string): Promise<OrderRow[]> {
  const r = await db.query(`SELECT ${ORDER_COLUMNS} FROM payment_order WHERE state = 'prepared' AND release_state <> 'waiting' AND requested_date <= $1::date ORDER BY id`, [today]);
  return r.rows.map(orderOfRow);
}

export interface NewOrder {
  entityId: string;
  billId: string;
  fromIban: string;
  toIban: string;
  reference: string;
  amount: { cents: number; currency: string };
  state: "draft" | "prepared";
  releaseState: "not_needed" | "waiting";
  requestedDate: string | null;
  instant: boolean;
  tellSupplier: boolean;
  batchId: string | null;
  partIndex: number | null;
  replacesId: string | null;
  createdBy: string | null;
  createdAt: string;
}

/** Writes one order of one bill and its link row (the ledger entry written BEFORE any bank call). */
export async function insertOrder(db: Db, o: NewOrder): Promise<OrderRow> {
  const id = newId("payment_order");
  await db
    .query(
      `INSERT INTO payment_order (id, entity_id, bill_id, subject_type, subject_id, batch_id, part_index, from_iban, to_iban, reference,
         amount_cents, amount_currency, state, release_state, requested_date, instant, tell_supplier, replaces_id, created_by, created_at)
       VALUES ($1, $2, $3, 'bill', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::date, $14, $15, $16, $17, $18)`,
      [id, o.entityId, o.billId, o.batchId, o.partIndex, o.fromIban, o.toIban, o.reference, o.amount.cents, o.amount.currency, o.state, o.releaseState, o.requestedDate, o.instant, o.tellSupplier, o.replacesId, o.createdBy, o.createdAt],
    )
    .catch((e: unknown) => {
      // the database's one live whole-bill order per bill (part_index null): a second concurrent Pay lands here
      if ((e as { code?: string }).code === "23505") throw new ApiFailure("conflict", "this bill already has its payment order");
      throw e;
    });
  await db.query("INSERT INTO payment_order_bill (payment_order_id, bill_id, amount_cents, amount_currency) VALUES ($1, $2, $3, $4)", [id, o.billId, o.amount.cents, o.amount.currency]);
  const row = await orderById(db, id);
  if (row === null) throw new ApiFailure("internal", "payment_order: the row written was not read back");
  return row;
}

export async function setOrder(db: Db, id: string, change: Partial<{ state: string; releaseState: string; bankLink: string | null; failureCode: string | null; failureText: string | null; requestedDate: string | null; instant: boolean }>): Promise<OrderRow> {
  const sets: string[] = [];
  const values: unknown[] = [id];
  const col = { state: "state", releaseState: "release_state", bankLink: "bank_link", failureCode: "failure_code", failureText: "failure_text", requestedDate: "requested_date", instant: "instant" } as const;
  for (const [k, v] of Object.entries(change) as Array<[keyof typeof col, unknown]>) {
    values.push(v);
    sets.push(`${col[k]} = $${values.length}${k === "requestedDate" ? "::date" : ""}`);
  }
  if (sets.length > 0) await db.query(`UPDATE payment_order SET ${sets.join(", ")} WHERE id = $1`, values);
  const row = await orderById(db, id);
  if (row === null) throw notFound();
  return row;
}

/** A live order that replaces this one (a retry already made). */
export async function replacementOf(db: Db, orderId: string): Promise<string | null> {
  const r = await db.query<{ id: string }>("SELECT id FROM payment_order WHERE replaces_id = $1 AND state = ANY($2::text[]) LIMIT 1", [orderId, LIVE_ORDER_STATES]);
  return r.rows[0]?.id ?? null;
}

// ------------------------------------------------------------------ payment runs (payment_batch, kind bill_run)

export interface BatchRow {
  id: string;
  organisationId: string;
  entityId: string;
  name: string | null;
  runDate: string;
  payingAccount: string;
  state: string;
  kind: string;
  builtBy: string | null;
  releasedBy: string | null;
  bankCall: string | null;
}

const BATCH_COLUMNS = "id, organisation_id, entity_id, name, to_char(run_date, 'YYYY-MM-DD') AS run_date, paying_account, state, kind, built_by, released_by, bank_call";
const batchOfRow = (r: Record<string, unknown>): BatchRow => ({
  id: String(r.id), organisationId: String(r.organisation_id), entityId: String(r.entity_id), name: (r.name as string | null) ?? null, runDate: String(r.run_date),
  payingAccount: String(r.paying_account), state: String(r.state), kind: String(r.kind), builtBy: (r.built_by as string | null) ?? null,
  releasedBy: (r.released_by as string | null) ?? null, bankCall: (r.bank_call as string | null) ?? null,
});

export async function insertRun(db: Db, b: { organisationId: string; entityId: string; name: string; runDate: string; payingAccount: string; builtBy: string }): Promise<BatchRow> {
  const id = v2Id("payment_batch");
  const r = await db.query(
    `INSERT INTO payment_batch (id, organisation_id, entity_id, name, run_date, paying_account, state, kind, built_by, bank_call)
     VALUES ($1, $2, $3, $4, $5::date, $6, 'open', 'bill_run', $7, 'per_order') RETURNING ${BATCH_COLUMNS}`,
    [id, b.organisationId, b.entityId, b.name, b.runDate, b.payingAccount, b.builtBy],
  );
  return batchOfRow(r.rows[0]);
}

export async function runById(db: Db, s: Session, id: string): Promise<BatchRow | null> {
  const r = await db.query(`SELECT ${BATCH_COLUMNS} FROM payment_batch WHERE id = $1 AND organisation_id = $2 AND entity_id = ANY($3::text[])`, [id, s.organisationId, s.entityIds]);
  return r.rows[0] === undefined ? null : batchOfRow(r.rows[0]);
}

/**
 * The once-only step of a release (HR-BILL-01): open → handed_to_bank_app in ONE conditional update. A second tap
 * waits on the row lock, then finds it no longer open and gets null: the caller answers conflict, no bank call.
 */
export async function claimRelease(db: Db, s: Session, id: string): Promise<BatchRow | null> {
  const r = await db.query(
    `UPDATE payment_batch SET state = 'handed_to_bank_app', released_by = $2
     WHERE id = $1 AND organisation_id = $3 AND entity_id = ANY($4::text[]) AND state = 'open' AND kind = 'bill_run' RETURNING ${BATCH_COLUMNS}`,
    [id, s.personId, s.organisationId, s.entityIds],
  );
  return r.rows[0] === undefined ? null : batchOfRow(r.rows[0]);
}

/** BILL-59 at release: an order whose bill may not be paid now leaves its run, unsent; the reason stays on the order. */
export async function removeFromRun(db: Db, orderId: string, why: string): Promise<OrderRow> {
  await db.query("UPDATE payment_order SET batch_id = NULL, failure_code = 'removed', failure_text = $2 WHERE id = $1", [orderId, why.slice(0, 500)]);
  const row = await orderById(db, orderId);
  if (row === null) throw notFound();
  return row;
}

export async function attachToRun(db: Db, orderIds: readonly string[], batchId: string): Promise<number> {
  const r = await db.query("UPDATE payment_order SET batch_id = $2 WHERE id = ANY($1::text[]) AND batch_id IS NULL AND state IN ('draft', 'prepared')", [[...orderIds], batchId]);
  return r.rowCount ?? 0;
}

// ------------------------------------------------------------------ supplier credits

export interface CreditRow {
  id: string;
  supplierId: string;
  number: string;
  amount: { cents: number; currency: string };
  amountLeft: { cents: number; currency: string };
  issuedOn: string | null;
  documentId: string | null;
  origin: string;
  state: string;
}
const CREDIT_COLUMNS = "id, supplier_id, number, amount_cents, amount_currency, amount_left_cents, amount_left_currency, to_char(issued_on, 'YYYY-MM-DD') AS issued_on, document_id, origin, state";
const creditOfRow = (r: Record<string, unknown>): CreditRow => ({
  id: String(r.id), supplierId: String(r.supplier_id), number: String(r.number), amount: { cents: Number(r.amount_cents), currency: String(r.amount_currency) },
  amountLeft: { cents: Number(r.amount_left_cents ?? r.amount_cents), currency: String(r.amount_left_currency ?? r.amount_currency) },
  issuedOn: (r.issued_on as string | null) ?? null, documentId: (r.document_id as string | null) ?? null, origin: String(r.origin), state: String(r.state),
});

export async function listCredits(db: Db, s: Session, q: { supplierId?: string; state?: string }): Promise<CreditRow[]> {
  const r = await db.query(
    `SELECT ${CREDIT_COLUMNS} FROM supplier_credit WHERE organisation_id = $1 AND ($2::text IS NULL OR supplier_id = $2) AND ($3::text IS NULL OR state = $3)
     ORDER BY issued_on DESC NULLS LAST, id LIMIT 500`,
    [s.organisationId, q.supplierId ?? null, q.state ?? null],
  );
  return r.rows.map(creditOfRow);
}

export async function insertCredit(db: Db, s: Session, c: { supplierId: string; number: string; amount: { cents: number; currency: string }; issuedOn: string | null; documentId: string | null }): Promise<CreditRow> {
  const r = await db.query(
    `INSERT INTO supplier_credit (id, organisation_id, supplier_id, number, amount_cents, amount_currency, amount_left_cents, amount_left_currency, issued_on, document_id, origin, state)
     VALUES ($1, $2, $3, $4, $5, $6, $5, $6, $7::date, $8, 'hand', 'open') RETURNING ${CREDIT_COLUMNS}`,
    [v2Id("supplier_credit"), s.organisationId, c.supplierId, c.number, c.amount.cents, c.amount.currency, c.issuedOn, c.documentId],
  );
  return creditOfRow(r.rows[0]);
}

export async function creditById(db: Db, s: Session, id: string, lock = false): Promise<CreditRow | null> {
  const r = await db.query(`SELECT ${CREDIT_COLUMNS} FROM supplier_credit WHERE id = $1 AND organisation_id = $2 ${lock ? "FOR UPDATE" : ""}`, [id, s.organisationId]);
  return r.rows[0] === undefined ? null : creditOfRow(r.rows[0]);
}

export async function useCredit(db: Db, s: Session, credit: CreditRow, billId: string, cents: number): Promise<{ useId: string; credit: CreditRow }> {
  const useId = v2Id("credit_use");
  await db.query("INSERT INTO credit_use (id, organisation_id, credit_id, bill_id, amount_cents, amount_currency) VALUES ($1, $2, $3, $4, $5, $6)", [
    useId, s.organisationId, credit.id, billId, cents, credit.amount.currency,
  ]);
  const left = credit.amountLeft.cents - cents;
  const r = await db.query(`UPDATE supplier_credit SET amount_left_cents = $2, amount_left_currency = $3, state = $4 WHERE id = $1 RETURNING ${CREDIT_COLUMNS}`, [
    credit.id, left, credit.amount.currency, left === 0 ? "used" : "open",
  ]);
  return { useId, credit: creditOfRow(r.rows[0]) };
}

// ------------------------------------------------------------------ the fee form's outside payments

export async function suppliersByKey(db: Db, organisationId: string, keys: readonly string[]): Promise<Map<string, string>> {
  const r = await db.query<{ id: string; name: string }>("SELECT id, name FROM supplier WHERE organisation_id = $1 AND (id = ANY($2::text[]) OR lower(name) = ANY($3::text[]))", [
    organisationId, [...keys], keys.map((k) => k.toLowerCase()),
  ]);
  const out = new Map<string, string>();
  for (const row of r.rows) {
    out.set(row.id, row.id);
    out.set(row.name.toLowerCase(), row.id);
  }
  return out;
}

export async function insertOutsidePayment(db: Db, p: { organisationId: string; supplierId: string; paidOn: string; cents: number; currency: string; kind: string | null; importedFrom: string }): Promise<string> {
  const id = v2Id("outside_fee_payment");
  await db.query("INSERT INTO outside_fee_payment (id, organisation_id, supplier_id, paid_on, amount_cents, amount_currency, kind, imported_from) VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8)", [
    id, p.organisationId, p.supplierId, p.paidOn, p.cents, p.currency, p.kind, p.importedFrom,
  ]);
  return id;
}

// ------------------------------------------------------------------ the euro figure beside a foreign order

/**
 * The euro value of a foreign amount, CONVERTED and saying so: the ECB rate of the bill's date (issued on, else its
 * creation day), else the last earlier one within FX_RATE_LOOKBACK_DAYS, one rounding half up (V2.convertMoney).
 * null when no rate is known. Shown beside the order; the order itself keeps the bill's own amount and currency.
 */
export async function euroValueOf(db: Db, billId: string, amount: { cents: number; currency: string }): Promise<{ amount: { cents: number; currency: "EUR" }; rateDate: string; converted: true } | null> {
  const day = (
    await db.query<{ day: string }>("SELECT to_char(coalesce(issued_on, (created_at AT TIME ZONE 'Europe/Brussels')::date), 'YYYY-MM-DD') AS day FROM bill WHERE id = $1", [billId])
  ).rows[0]?.day;
  if (day === undefined) return null;
  const rows = await db.query<{ id: string; currency: string; rate_date: string; per_euro_micros: string; per_euro_currency: string; per_euro_per: string }>(
    `SELECT id, currency, to_char(rate_date, 'YYYY-MM-DD') AS rate_date, per_euro_micros::text, per_euro_currency, per_euro_per
     FROM fx_rate WHERE currency = $1 AND rate_date <= $2::date AND rate_date >= $2::date - $3::int`,
    [amount.currency, day, V2.FX_RATE_LOOKBACK_DAYS],
  );
  const rates: V2.FxRateRow[] = rows.rows.map((r) => ({
    id: r.id, currency: r.currency as V2.CurrencyCode, rateDate: r.rate_date,
    perEuro: { micros: Number(r.per_euro_micros), currency: r.per_euro_currency as V2.CurrencyCode, per: r.per_euro_per as V2.Rate["per"] },
  }));
  try {
    const c = V2.convertMoney({ cents: amount.cents, currency: amount.currency as V2.CurrencyCode }, "EUR", day, rates);
    return c.rateDate === null ? null : { amount: { cents: c.money.cents, currency: "EUR" }, rateDate: c.rateDate, converted: true };
  } catch {
    return null; // no ECB rate for that currency and day: no euro figure, never a guessed one
  }
}

// ------------------------------------------------------------------ the release's sender (svc-approvals' decision key)

/** The decision key whose after-commit step sends this released order, or null before the first send. */
export async function releaseSenderOf(db: Db, orderId: string): Promise<string | null> {
  const r = await db.query<{ key: string }>(`SELECT detail->>'decisionKey' AS key FROM event_log WHERE action = $2 AND record_id = $1 ORDER BY at, id LIMIT 1`, [orderId, RELEASE_SENT_ACTION]);
  return r.rows[0]?.key ?? null;
}

/** Written in the claiming transaction, before the bank call: this decision key sends the order. */
export async function noteReleaseSender(db: Db, orderId: string, decisionKey: string, at: string): Promise<void> {
  await db.query(
    `INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail)
     SELECT $1, e.organisation_id, NULL, $2, o.id, $3, $4 FROM payment_order o JOIN entity e ON e.id = o.entity_id WHERE o.id = $5`,
    [newId("event_log"), RELEASE_SENT_ACTION, at, JSON.stringify({ decisionKey }), orderId],
  );
}

/**
 * A connection of the pool within `ms`, or a 503 upstream_down: the caller fails and is tried again later. A
 * connection that arrives after the wait is given back at once.
 */
export async function connectWithin(pool: pg.Pool, ms: number): Promise<pg.PoolClient> {
  let late = false;
  let timer: NodeJS.Timeout | undefined;
  const asked = pool.connect();
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      late = true;
      reject(new ApiFailure("upstream_down", `no database connection within ${ms} ms`));
    }, ms);
  });
  asked.then(
    (client) => {
      if (late) client.release();
    },
    () => undefined,
  );
  try {
    return await Promise.race([asked, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
