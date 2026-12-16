import { createHash } from "node:crypto";
import { documentFileKey } from "../../../adapters/files/keys.js";
import { newId } from "../../../core/ids.js";
import type { Ports } from "../../../ports/index.js";
import { READ_EVENT } from "../constants.js";
import { dueOnOf } from "../domain/due-date.js";
import type { Sql } from "../store.js";
import { newV2Id } from "../store.js";
import { readBillFile } from "./read-file.js";
import { autoSubmit } from "./auto-submit.js";
import { scanAndStore } from "./scan.js";
import type { BillFile, BillReading } from "./types.js";

/**
 * A draft is made in two steps so a person's edit always wins (BILL-18): startDraft writes the bill at `to_check`
 * with nothing read and its file; finishDraft reads the file and writes what it read ONLY if no field of the bill
 * changed since the start. A person's edit in between stops the read: the person's values stay, nothing is written.
 */
export type Origin = "mailbox" | "forward" | "upload" | "photo" | "spreadsheet" | "portal" | "accounting" | "recurring" | "copy" | "interface";
export interface Draft {
  billId: string;
  documentId: string;
  organisationId: string;
  entityId: string;
  supplierId: string;
  file: BillFile;
  now: string;
}
const READ_FIELDS = `supplier_id, number, total_cents::text AS total_cents, vat_cents::text AS vat_cents, issued_on::text AS issued_on, due_on::text AS due_on, iban, reference`;
const sourceOf = (o: Origin) => (o === "mailbox" || o === "forward" ? "mailbox" : o === "photo" ? "photo" : "upload");
export const sha256Of = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export interface DraftMail {
  intakeMailId: string;
  from: string;
  subject: string;
  receivedAt: string;
}
type DraftInput = { organisationId: string; entityId: string; supplierId: string; file: BillFile; origin: Origin; createdBy: string | null; now: string; mail?: DraftMail };

export async function startDraft(sql: Sql, ports: Ports, d: DraftInput): Promise<Draft> {
  const billId = newId("bill");
  const documentId = newId("document");
  const fileKey = documentFileKey(d.entityId, billId, d.file.fileName);
  await ports.files.put({ key: fileKey, bytes: d.file.bytes, contentType: d.file.contentType });
  await sql(
    `INSERT INTO bill (id, entity_id, supplier_id, file_key, source, origin, stage, created_by, created_at, intake_mail_id, mail_from, mail_subject, mail_received_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'to_check', $7, $8::timestamptz, $9, $10, $11, $12::timestamptz)`,
    [billId, d.entityId, d.supplierId, fileKey, sourceOf(d.origin), d.origin, d.createdBy, d.now, d.mail?.intakeMailId ?? null, d.mail?.from ?? null, d.mail?.subject ?? null, d.mail?.receivedAt ?? null],
  );
  await sql(
    `INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, read, created_by, created_at, bill_id, role, sha256) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8::timestamptz, $9, 'invoice', $10)`,
    [documentId, d.entityId, fileKey, d.file.fileName, d.file.contentType, sourceOf(d.origin), d.createdBy, d.now, billId, sha256Of(d.file.bytes)],
  );
  return { billId, documentId, organisationId: d.organisationId, entityId: d.entityId, supplierId: d.supplierId, file: d.file, now: d.now };
}

export async function finishDraft(sql: Sql, ports: Ports, d: Draft, given?: BillReading): Promise<"applied" | "stopped"> {
  const reading = given ?? (await readBillFile(sql, ports, d.organisationId, d.file));
  const now = (await sql<Record<string, string | null>>(`SELECT ${READ_FIELDS} FROM bill WHERE id = $1`, [d.billId]))[0];
  const untouched = now !== undefined && Object.entries(now).every(([k, v]) => (k === "supplier_id" ? v === d.supplierId : v === null));
  if (!untouched) {
    await readEvent(sql, d, reading, { stopped: true, why: "a person edited the draft during the read; their values are kept" });
    return "stopped";
  }
  const supplierId = d.supplierId;
  const terms = (await sql<{ t: number | null }>(`SELECT payment_terms_days AS t FROM supplier WHERE id = $1`, [supplierId]))[0]?.t ?? null;
  await sql(
    `UPDATE bill SET supplier_id = $2, number = $3, total_cents = $4, total_currency = $5, vat_cents = $6, vat_currency = CASE WHEN $6::bigint IS NULL THEN NULL ELSE $5 END,
       issued_on = $7::date, due_on = $8::date, iban = $9, reference = $10 WHERE id = $1`,
    [d.billId, supplierId, reading.number, reading.totalCents, reading.currency, reading.vatCents, reading.issuedOn, dueOnOf(reading, terms), reading.iban, reading.reference],
  );
  for (const [i, l] of reading.lines.entries()) {
    await sql(
      `INSERT INTO bill_line (id, organisation_id, bill_id, position, kind, description, amount_cents, amount_currency, quantity_milli) VALUES ($1, $2, $3, $4, 'expense', $5, $6, $7, $8)`,
      [newV2Id("bln"), d.organisationId, d.billId, i, l.description, l.amountCents, reading.currency, l.quantityMilli],
    );
  }
  await sql(`UPDATE document SET read = $2::jsonb WHERE id = $1`, [d.documentId, JSON.stringify(v1Read(reading))]);
  await readEvent(sql, d, reading, { stopped: false, why: null });
  await scanAndStore(sql, { organisationId: d.organisationId, billId: d.billId, supplierId, iban: reading.iban, totalCents: reading.totalCents, readName: reading.supplierName });
  await autoSubmit(sql, { organisationId: d.organisationId, billId: d.billId, supplierId, now: d.now }, "mail", reading.layer === "none" ? ["all"] : reading.toCheck);
  return "applied";
}

/** document.read keeps version 1's ReadValues shape (version 1 screens parse it); confidence 0 to 1. */
function v1Read(r: BillReading) {
  const c = (k: string) => (r.confidence[k] ?? 0) / 100;
  const m = (cents: number | null) => (cents === null ? null : { cents, currency: r.currency });
  return { supplier: r.supplierName, invoiceNumber: r.number, total: m(r.totalCents), vat: m(r.vatCents), date: r.issuedOn, dueOn: r.dueOn, reference: r.reference, iban: r.iban, confidence: { supplier: c("supplier"), total: c("total"), date: c("issuedOn"), reference: c("reference") } };
}

/** One event-log row per read: its layer, engine, checks and the fields sent to the person (Activity shows it). */
async function readEvent(sql: Sql, d: Draft, r: BillReading, extra: { stopped: boolean; why: string | null }): Promise<void> {
  const detail = { layer: r.layer, engine: r.engine, toCheck: r.toCheck, note: r.note, lines: r.lines.length, documentId: d.documentId, ...extra };
  await sql(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES ($1, $2, NULL, $3, $4, $5::timestamptz, $6::jsonb)`, [newId("event_log"), d.organisationId, READ_EVENT, d.billId, d.now, JSON.stringify(detail)]);
}
