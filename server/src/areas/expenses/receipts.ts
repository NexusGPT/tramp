import { createHash } from "node:crypto";
import { ReadValues } from "@tramp/contracts";
import { documentFileKey } from "../../adapters/files/keys.js";
import { newId } from "../../core/index.js";
import type { Ports } from "../../ports/index.js";
import { ApiFailure } from "../../ports/index.js";
import { MAX_UPLOAD_BYTES, RECEIPT_DAYS_AFTER, RECEIPT_DAYS_BEFORE } from "./constants.js";
import type { Db } from "./db.js";
import type { Session } from "../../ports/index.js";
import { addDays, fold, seesAll } from "./db.js";
import type { FileIn } from "./input.js";
import type { ExpenseFacts } from "./load.js";
import { originalOf, paymentOf } from "./money.js";

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
export type DocumentSource = "photo" | "upload" | "camera_roll" | "declaration" | "structured_file" | "extension" | "email_forward";

/** The bytes of an uploaded file, or `invalid` naming the field (never a silent partial decode). */
export function bytesOf(file: FileIn, path: string): Uint8Array {
  const compact = file.contentBase64.replace(/\s+/g, "");
  if (!BASE64.test(compact)) throw new ApiFailure("invalid", "the file is not base64", { fields: [{ path, problem: "not base64" }] });
  const bytes = Buffer.from(compact, "base64");
  if (bytes.length === 0) throw new ApiFailure("invalid", "the file is empty", { fields: [{ path, problem: "empty" }] });
  if (bytes.length > MAX_UPLOAD_BYTES) throw new ApiFailure("invalid", `the file is over ${MAX_UPLOAD_BYTES} bytes`, { fields: [{ path, problem: "too large" }] });
  return new Uint8Array(bytes);
}

/** What the reader reads on a receipt (upstream_down and invalid from the reader go through as they are). */
export async function readReceipt(ports: Ports, file: FileIn, bytes: Uint8Array): Promise<ReadValues> {
  return ReadValues.parse(await ports.reader.read({ kind: "document", bytes, contentType: file.contentType, fileName: file.fileName }));
}

/**
 * Stores the file and its document row, ONCE per file and entity: the same bytes sent twice (two taps, a retry, two
 * uploads at once) answer the document already stored (sha256, under a lock held by the caller's transaction).
 */
export async function storeDocument(
  db: Db,
  ports: Ports,
  d: { entityId: string; file: Pick<FileIn, "fileName" | "contentType">; bytes: Uint8Array; source: DocumentSource; read: ReadValues | null; createdBy: string | null },
): Promise<string> {
  const sha = createHash("sha256").update(d.bytes).digest("hex");
  await db.query(`SELECT pg_advisory_xact_lock(hashtext('expense-document:' || $1 || ':' || $2))`, [d.entityId, sha]);
  const same = await db.query<{ id: string }>(`SELECT id FROM document WHERE entity_id = $1 AND sha256 = $2 ORDER BY created_at, id LIMIT 1`, [d.entityId, sha]);
  const known = same.rows[0]?.id;
  if (known !== undefined) return known;
  const id = newId("document");
  const key = documentFileKey(d.entityId, id, d.file.fileName);
  await ports.files.put({ key, bytes: d.bytes, contentType: d.file.contentType });
  await db.query(
    `INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, read, created_by, created_at, sha256) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)`,
    [id, d.entityId, key, d.file.fileName, d.file.contentType, d.source, d.read === null ? null : JSON.stringify(d.read), d.createdBy, ports.clock.now(), sha],
  );
  return id;
}

/** Pairs a document with the expense's movement: `confirmed` when a person attaches it, `sure` when tramp matched it. */
export async function pairDocument(db: Db, x: Pick<ExpenseFacts, "entityId" | "movementId">, documentId: string, by: string | null, now: string): Promise<void> {
  const state = by === null ? "sure" : "confirmed";
  await db.query(`SELECT pg_advisory_xact_lock(hashtext('expense-pair:' || $1 || ':' || $2))`, [x.movementId, documentId]);
  await db.query(
    `INSERT INTO pair (id, entity_id, movement_id, document_id, rule, state, confirmed_by, confirmed_at, created_at)
     SELECT $1, $2, $3, $4, 'expense_receipt', $5, $6, $7, $8
     WHERE NOT EXISTS (SELECT 1 FROM pair WHERE movement_id = $3 AND document_id = $4 AND state <> 'rejected')`,
    [newId("pair"), x.entityId, x.movementId, documentId, state, by, by === null ? null : now, now],
  );
}


/**
 * The receipt's check against its payment (EXP-10; EXP_AUTO_CHECK_FIELDS: amount, supplier, date). "Checked" when
 * the three agree; else "Not checked" with each difference, both values side by side. A missing read value is a
 * difference: nothing is checked that was not read.
 */
export function checkOf(read: ReadValues | null, x: Pick<ExpenseFacts, "amountCents" | "amountCurrency" | "counterparty" | "date" | "originalCents" | "originalCurrency">) {
  const total = read?.total ?? null;
  // A read amount keeps its currency: it equals the payment in the account's currency, or the bank's original amount
  // in the same currency, to the cent (CORE-SEAMS-V2 round 3); never another currency's cents, never by conversion.
  const own = paymentOf(x);
  const original = originalOf(x);
  const payment = total !== null && total.currency !== own.currency && original !== null && original.currency === total.currency ? original : own;
  const amount = total !== null && total.cents === payment.cents && total.currency === payment.currency ? null : { receipt: total, payment };
  const s = read?.supplier ?? null;
  const supplier = s !== null && (fold(x.counterparty).includes(fold(s)) || fold(s).includes(fold(x.counterparty))) ? null : { receipt: s, payment: x.counterparty };
  const d = read?.date ?? null;
  const inWindow = d !== null && x.date >= addDays(d, -RECEIPT_DAYS_AFTER) && x.date <= addDays(d, RECEIPT_DAYS_BEFORE);
  const date = inWindow ? null : { receipt: d, payment: x.date };
  return { label: amount === null && supplier === null && date === null ? "Checked" : "Not checked", amount, supplier, date };
}

/**
 * The stored documents `session` may put on an expense or a comment: within the caller's companies, and its own (it
 * added it) or already on an expense the caller reads; a reviewer (finance lead, accountant) any of their companies'.
 * Another person's document in the same company is out of reach: the answer is not_found, as for a missing one.
 */
export async function reachableDocuments(db: Db, session: Session, ids: readonly string[]): Promise<boolean> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return true;
  const r = await db.query<{ id: string }>(
    `SELECT d.id FROM document d WHERE d.id = ANY($1::text[]) AND d.entity_id = ANY($2::text[])
       AND ($3::boolean OR d.created_by = $4 OR EXISTS (
         SELECT 1 FROM pair p JOIN expense e ON e.movement_id = p.movement_id
         WHERE p.document_id = d.id AND p.state <> 'rejected' AND e.organisation_id = $5 AND e.spender_person_id = $4))`,
    [unique, session.entityIds, seesAll(session), session.personId, session.organisationId],
  );
  return r.rows.length === unique.length;
}
