import { SIGNED_LINK_SECONDS } from "../../../adapters/files/keys.js";
import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { Session, UseCaseContext } from "../../../ports/index.js";
import type { Sql } from "../store.js";
import { billsSql } from "../store.js";

/** What every use case of this part starts from: the session (tenant scope), the pool and its SQL. */
export function partsOf(ctx: UseCaseContext) {
  const session = sessionOf(ctx);
  const pool = dbOf(ctx).pool;
  return { session, pool, sql: billsSql(pool) };
}

export interface BillRow {
  id: string;
  entity_id: string;
  supplier_id: string | null;
  number: string | null;
  total_cents: string | null;
  vat_cents: string | null;
  iban: string | null;
  reference: string | null;
  stage: string;
  created_by: string | null;
  file_key: string;
}

/** The bill if it lies in the session's entities, else not_found (the same body as a missing bill). */
export async function billInScope(sql: Sql, session: Session, billId: string, lock = false): Promise<BillRow> {
  const rows = await sql<BillRow>(
    `SELECT id, entity_id, supplier_id, number, total_cents::text AS total_cents, vat_cents::text AS vat_cents, iban, reference, stage, created_by, file_key
       FROM bill WHERE id = $1 AND entity_id = ANY($2::text[])${lock ? " FOR UPDATE" : ""}`,
    [billId, session.entityIds],
  );
  const row = rows[0];
  if (row === undefined) throw notFound();
  return row;
}

/** One event-log row written by the use case itself (reads, or details the core's own row does not carry). */
export async function logEvent(sql: Sql, row: { id: string; organisationId: string; personId: string | null; action: string; recordId: string; at: string; detail: Record<string, unknown> }): Promise<void> {
  await sql(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::jsonb)`, [
    row.id, row.organisationId, row.personId, row.action, row.recordId, row.at, JSON.stringify(row.detail),
  ]);
}

/** RFC 4180 CSV: every cell quoted when it holds a comma, a quote or a line break. */
export function toCsv(rows: ReadonlyArray<ReadonlyArray<string | number | null>>): string {
  const cell = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}

/** Stores a generated file and answers its signed link (SIGNED_LINK_SECONDS, as version 1's exports). */
export async function storeAndLink(ctx: UseCaseContext, key: string, fileName: string, contentType: string, bytes: Uint8Array) {
  await ctx.ports.files.put({ key, bytes, contentType });
  return ctx.ports.files.signedRead({ key, fileName, contentType, expiresInSeconds: SIGNED_LINK_SECONDS });
}

/** Euro cents as text "412.00". */
export const euros = (cents: string | number | null) => (cents === null ? null : (Number(cents) / 100).toFixed(2));
