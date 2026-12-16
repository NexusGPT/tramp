import { BankAccount, DuplicateVerdict } from "@tramp/contracts";
import type { DuplicatesApi } from "@tramp/contracts";
import { z } from "zod";
import { hasColumn } from "../areas/entities/columns.js";
import { dbOf, sessionOf } from "../core/index.js";
import type { CoreDatabase } from "../core/index.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";

type DuplicateView = z.infer<typeof DuplicatesApi.DuplicateView>;
type Payment = DuplicateView["payments"][number];

/**
 * One row per payment of a duplicate (two per duplicate), with the document of its sure or confirmed pair, if any.
 * A duplicate may span two entities (multi-entity.md 5.6, ENT-30): the first payment is d.entity_id's, the second
 * d.second_entity_id's when set. Scope: the session's entities ($1) must hold BOTH entities of the duplicate (spec 6:
 * with one of the two in scope the row is not shown), and every joined record is read in its payment's own entity.
 * $2 entity chip or null (either entity) · $3 only undecided · $4 duplicate ids or null. `second` is the column, or
 * NULL on a database before 0004 (version 1's tests): every duplicate is then one entity's, as in version 1.
 */
const paymentsSql = (second: string): string => `
SELECT d.id, d.entity_id, e.name AS entity_name, pe.bank_accounts, d.shared_fields, d.verdict, d.refund_to_ask, p.ord,
       m.id AS movement_id, to_char(m.date, 'YYYY-MM-DD') AS date, m.time, m.bank_account_iban, m.amount_cents::text AS cents,
       m.counterparty, m.counterparty_iban, doc.invoice_number, doc.file_name, pe.name AS payment_entity_name,
       ${second} IS NOT NULL AND ${second} <> d.entity_id AS cross_entity
FROM duplicate d
JOIN entity e ON e.id = d.entity_id
CROSS JOIN LATERAL (VALUES (1, d.first_movement_id, d.entity_id), (2, d.second_movement_id, coalesce(${second}, d.entity_id))) AS p(ord, movement_id, entity_id)
JOIN movement m ON m.id = p.movement_id AND m.entity_id = p.entity_id
JOIN entity pe ON pe.id = m.entity_id
LEFT JOIN LATERAL (
  SELECT x.read->>'invoiceNumber' AS invoice_number, x.file_name
  FROM pair pr JOIN document x ON x.id = pr.document_id AND x.entity_id = pr.entity_id
  WHERE pr.movement_id = m.id AND pr.entity_id = m.entity_id AND pr.state IN ('sure', 'confirmed')
  ORDER BY pr.id LIMIT 1
) doc ON true
WHERE d.entity_id = ANY($1::text[]) AND (${second} IS NULL OR ${second} = ANY($1::text[]))
  AND ($2::text IS NULL OR d.entity_id = $2 OR ${second} = $2)
  AND (NOT $3::boolean OR d.verdict IS NULL) AND ($4::text[] IS NULL OR d.id = ANY($4::text[]))
ORDER BY d.id, p.ord`;

const Row = z.object({
  id: z.string(), entity_id: z.string(), entity_name: z.string(), bank_accounts: z.array(BankAccount),
  shared_fields: z.array(z.enum(["supplier", "amount", "reference", "iban"])), verdict: DuplicateVerdict.nullable(), refund_to_ask: z.boolean(),
  ord: z.number().int(), movement_id: z.string(), date: z.string(), time: z.string().nullable(), bank_account_iban: z.string(),
  cents: z.string().regex(/^\d+$/).transform(Number).refine(Number.isSafeInteger, "amount over the safe integer range"),
  counterparty: z.string(), counterparty_iban: z.string().nullable(), invoice_number: z.string().nullable(), file_name: z.string().nullable(),
  payment_entity_name: z.string(), cross_entity: z.boolean(),
});
type Row = z.infer<typeof Row>;
const SupplierRow = z.object({ id: z.string(), name: z.string(), known_ibans: z.array(z.string()) });
type SupplierRow = z.infer<typeof SupplierRow>;

export interface DuplicateFilter {
  entityId?: string | undefined;
  openOnly?: boolean | undefined;
  ids?: string[] | undefined;
}

const plainIban = (iban: string): string => iban.replace(/\s+/g, "").toUpperCase();

/**
 * The account as screens name it ('BNP 2204'); an IBAN the entity does not list shows masked ('BE12 •••• 2204').
 * A payment of a duplicate across two entities names its own entity first ('Centre Cobalt · KBC 7781'), so the row
 * names both entities (ENT-30) within version 1's view.
 */
function accountLabel(row: Row): string {
  const own = row.bank_accounts.find((a) => plainIban(a.iban) === plainIban(row.bank_account_iban));
  const iban = plainIban(row.bank_account_iban);
  const label = own ? own.label : `${iban.slice(0, 4)} •••• ${iban.slice(-4)}`;
  return row.cross_entity ? `${row.payment_entity_name} · ${label}` : label;
}

/** The organisation's supplier of a payment: a known IBAN first, then the same name; else the bank's counterparty name. */
function supplierOf(row: Row, suppliers: SupplierRow[]): DuplicateView["supplier"] {
  const iban = row.counterparty_iban === null ? null : plainIban(row.counterparty_iban);
  const byIban = iban === null ? undefined : suppliers.find((s) => s.known_ibans.some((k) => plainIban(k) === iban));
  const name = row.counterparty.trim().toLowerCase();
  const found = byIban ?? suppliers.find((s) => s.name.trim().toLowerCase() === name);
  return found ? { id: found.id, name: found.name } : { id: null, name: row.counterparty };
}

function paymentOf(row: Row): Payment {
  const matched = row.file_name !== null;
  const documentLabel = !matched ? null : row.invoice_number ? `Invoice ${row.invoice_number}` : row.file_name;
  return { movementId: row.movement_id, date: row.date, time: row.time, accountLabel: accountLabel(row), documentLabel, matched };
}

const dayNumber = (isoDate: string): number => Date.UTC(Number(isoDate.slice(0, 4)), Number(isoDate.slice(5, 7)) - 1, Number(isoDate.slice(8, 10))) / 86_400_000;
const sortKey = (v: DuplicateView): string => `${v.payments[1]?.date ?? ""} ${v.payments[1]?.time ?? ""} ${v.id}`;

/** The views of the duplicates in the session's scope that pass `filter`, oldest second payment first. */
export async function loadDuplicateViews(db: CoreDatabase, session: Session, filter: DuplicateFilter): Promise<DuplicateView[]> {
  const values = [session.entityIds, filter.entityId ?? null, filter.openOnly === true, filter.ids ?? null];
  const second = (await hasColumn(db.pool, "duplicate", "second_entity_id")) ? "d.second_entity_id" : "NULL::text";
  const rows = z.array(Row).parse((await db.pool.query(paymentsSql(second), values)).rows);
  if (rows.length === 0) return [];
  const supplierRows = await db.pool.query("SELECT id, name, known_ibans FROM supplier WHERE organisation_id = $1", [session.organisationId]);
  const suppliers = z.array(SupplierRow).parse(supplierRows.rows);
  const byId = new Map<string, Row[]>();
  for (const row of rows) byId.set(row.id, [...(byId.get(row.id) ?? []), row]);
  const views: DuplicateView[] = [];
  for (const [id, pair] of byId) {
    const [first, second] = pair;
    if (first === undefined || second === undefined) throw new Error(`duplicate ${id}: a payment row is missing (${pair.length} found)`);
    views.push({
      id, entity: { id: first.entity_id, name: first.entity_name }, supplier: supplierOf(first, suppliers),
      amount: { cents: second.cents, currency: "EUR" }, timesPaid: pair.length,
      daysApart: Math.abs(dayNumber(second.date) - dayNumber(first.date)), payments: pair.map(paymentOf),
      sharedFields: first.shared_fields, verdict: first.verdict, refundToAsk: first.refund_to_ask,
    });
  }
  return views.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
}

/** GET /v1/duplicates: Payments made twice, in the person's scope (narrowed by the entity chip), oldest second payment first. */
export async function listDuplicates(ctx: UseCaseContext, input: RouteInput<undefined, z.infer<typeof DuplicatesApi.ListDuplicatesQuery>, undefined>): Promise<z.infer<typeof DuplicatesApi.ListDuplicatesResponse>> {
  const items = await loadDuplicateViews(dbOf(ctx), sessionOf(ctx), { entityId: input.query.entityId, openOnly: input.query.open === "true" });
  return { items };
}
