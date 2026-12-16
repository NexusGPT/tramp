import type { V2 } from "@tramp/contracts";
import { int, newIdOf } from "./db.js";
import type { Db } from "./db.js";

/** One sync_item as the contract names it (contracts/src/v2/accounting-sync.ts SyncItem). */
export type SyncItemRow = V2.SyncItem;

const COLUMNS = `id, organisation_id, entity_id, subject_type, subject_id, written_by_area, connection_id, run_id, operation, state, idempotency_key,
  remote_id, remote_link, accounting_date::text AS accounting_date, moved_from_date::text AS moved_from_date, amount_cents, amount_currency,
  original_amount_cents, original_amount_currency, error_message, attempts, "by", synced_at, read_back_at`;

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v));

export function itemOf(r: Record<string, unknown>): SyncItemRow {
  return {
    id: String(r.id),
    organisationId: String(r.organisation_id),
    entityId: String(r.entity_id),
    subjectType: r.subject_type as SyncItemRow["subjectType"],
    subjectId: String(r.subject_id),
    writtenByArea: (r.written_by_area as SyncItemRow["writtenByArea"]) ?? null,
    connectionId: String(r.connection_id),
    runId: (r.run_id as string | null) ?? null,
    operation: r.operation as SyncItemRow["operation"],
    state: r.state as SyncItemRow["state"],
    idempotencyKey: String(r.idempotency_key),
    remoteId: (r.remote_id as string | null) ?? null,
    remoteLink: (r.remote_link as string | null) ?? null,
    accountingDate: String(r.accounting_date),
    movedFromDate: (r.moved_from_date as string | null) ?? null,
    amount: { cents: int(r.amount_cents), currency: r.amount_currency as V2.Money["currency"] },
    originalAmount: r.original_amount_cents === null || r.original_amount_cents === undefined ? null : { cents: int(r.original_amount_cents), currency: r.original_amount_currency as V2.Money["currency"] },
    errorMessage: (r.error_message as string | null) ?? null,
    attempts: r.attempts === null ? null : int(r.attempts),
    by: (r.by as string | null) ?? null,
    syncedAt: iso(r.synced_at),
    readBackAt: iso(r.read_back_at),
  } as SyncItemRow;
}

/** The item of one idempotency key, locked FOR UPDATE inside the caller's transaction. */
export async function itemByKey(db: Db, organisationId: string, key: string, lock: boolean): Promise<SyncItemRow | null> {
  const r = await db.query(`SELECT ${COLUMNS} FROM sync_item WHERE organisation_id = $1 AND idempotency_key = $2 ORDER BY id LIMIT 1${lock ? " FOR UPDATE" : ""}`, [organisationId, key]);
  return r.rows[0] ? itemOf(r.rows[0]) : null;
}

export async function itemIn(db: Db, entityIds: readonly string[], id: string, lock = false): Promise<SyncItemRow | null> {
  const r = await db.query(`SELECT ${COLUMNS} FROM sync_item WHERE id = $1 AND entity_id = ANY($2::text[])${lock ? " FOR UPDATE" : ""}`, [id, entityIds]);
  return r.rows[0] ? itemOf(r.rows[0]) : null;
}

export interface NewItem {
  organisationId: string;
  entityId: string;
  subjectType: SyncItemRow["subjectType"];
  subjectId: string;
  writtenByArea: "sync" | "close";
  connectionId: string;
  runId: string | null;
  operation: "push" | "reverse" | "delete";
  state: SyncItemRow["state"];
  idempotencyKey: string;
  accountingDate: string;
  movedFromDate: string | null;
  amount: V2.Money;
  errorMessage: string | null;
  attempts: number;
  by: string | null;
}

export async function insertItem(db: Db, n: NewItem): Promise<string> {
  const id = newIdOf("syi");
  await db.query(
    `INSERT INTO sync_item (id, organisation_id, entity_id, subject_type, subject_id, written_by_area, connection_id, run_id, operation, state,
       idempotency_key, accounting_date, moved_from_date, amount_cents, amount_currency, error_message, attempts, "by")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    [id, n.organisationId, n.entityId, n.subjectType, n.subjectId, n.writtenByArea, n.connectionId, n.runId, n.operation, n.state, n.idempotencyKey,
      n.accountingDate, n.movedFromDate, n.amount.cents, n.amount.currency, n.errorMessage, n.attempts, n.by],
  );
  return id;
}

/** Sets the named columns of one item (column names come from this file, never from a request). */
export async function updateItem(db: Db, id: string, set: Partial<Record<"state" | "run_id" | "remote_id" | "remote_link" | "error_message" | "attempts" | "synced_at" | "read_back_at" | "accounting_date" | "moved_from_date" | "by" | "amount_cents", unknown>>): Promise<void> {
  const keys = Object.keys(set);
  if (keys.length === 0) return;
  const assigns = keys.map((k, i) => `${k === "by" ? `"by"` : k} = $${i + 2}`).join(", ");
  await db.query(`UPDATE sync_item SET ${assigns} WHERE id = $1`, [id, ...keys.map((k) => set[k as keyof typeof set])]);
}

export interface ItemFilter {
  entityIds: readonly string[];
  states?: readonly string[];
  subjectKind?: string;
  from?: string;
  to?: string;
  runId?: string;
}

export async function listItems(db: Db, f: ItemFilter, limit = 500): Promise<SyncItemRow[]> {
  const where = [`entity_id = ANY($1::text[])`];
  const values: unknown[] = [f.entityIds];
  const add = (sql: string, v: unknown) => {
    values.push(v);
    where.push(sql.replace("?", `$${values.length}`));
  };
  if (f.states && f.states.length > 0) add(`state = ANY(?::text[])`, f.states);
  if (f.subjectKind) add(`subject_type = ?`, f.subjectKind);
  if (f.from) add(`accounting_date >= ?::date`, f.from);
  if (f.to) add(`accounting_date <= ?::date`, f.to);
  if (f.runId) add(`run_id = ?`, f.runId);
  const r = await db.query(`SELECT ${COLUMNS} FROM sync_item WHERE ${where.join(" AND ")} ORDER BY accounting_date DESC, id LIMIT ${limit}`, values);
  return r.rows.map(itemOf);
}
