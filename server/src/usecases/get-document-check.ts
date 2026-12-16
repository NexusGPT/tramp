import { personRef, ReadMoney, ReadValues } from "@tramp/contracts";
import type { DocumentCheck, DocumentView, MovementsApi } from "@tramp/contracts";
import type { z } from "zod";
import { SIGNED_LINK_SECONDS } from "../adapters/files/keys.js";
import { dbOf, notFound, sessionOf } from "../core/index.js";
import { hasColumn } from "../areas/entities/columns.js";
import { checkDocument } from "../domain/document-check/index.js";
import type { Ports, RouteInput, Session, UseCaseContext } from "../ports/index.js";
import { loadMovement } from "./list-movements.js";
import type { Db, MovementRecord } from "./list-movements.js";

export interface DocumentRecord {
  id: string;
  entityId: string;
  fileKey: string;
  fileName: string;
  contentType: string;
  source: DocumentView["source"];
  read: ReadValues | null;
  addedBy: { id: string; name: string } | null;
}

/**
 * One document of the movement's entity, inside the caller's scope (filtered in the query), or null.
 * A document of another entity than the payment's is not this payment's document: null as well.
 */
export async function loadDocument(q: Db, session: Session, documentId: string, entityId: string): Promise<DocumentRecord | null> {
  const r = await q.query<Record<string, unknown>>(
    `SELECT d.id, d.entity_id, d.file_key, d.file_name, d.content_type, d.source, d.read, p.id AS by_id, p.name AS by_name
     FROM document d LEFT JOIN person p ON p.id = d.created_by AND p.organisation_id = $3
     WHERE d.id = $1 AND d.entity_id = ANY($2::text[]) AND d.entity_id = $4`,
    [documentId, session.entityIds, session.organisationId, entityId],
  );
  const row = r.rows[0];
  if (!row) return null;
  return {
    id: String(row.id), entityId: String(row.entity_id), fileKey: String(row.file_key), fileName: String(row.file_name),
    contentType: String(row.content_type), source: row.source as DocumentView["source"],
    // a stored read that breaks the contract is a defect of its writer: 500 with the zod issue, never a guess
    read: ReadValues.nullable().parse(row.read ?? null),
    addedBy: row.by_id ? { id: String(row.by_id), name: String(row.by_name) } : null,
  };
}

/** The DocumentView of a stored document: its read values and a short-lived signed link to its file (C18). */
export async function documentView(ports: Ports, doc: DocumentRecord): Promise<DocumentView> {
  const file = await ports.files.signedRead({ key: doc.fileKey, fileName: doc.fileName, contentType: doc.contentType, expiresInSeconds: SIGNED_LINK_SECONDS });
  return {
    id: doc.id, source: doc.source, file,
    supplier: doc.read?.supplier ?? null, invoiceNumber: doc.read?.invoiceNumber ?? null, total: doc.read?.total ?? null,
    date: doc.read?.date ?? null, reference: doc.read?.reference ?? null,
    addedBy: doc.addedBy === null ? null : personRef(doc.addedBy),
  };
}

/** The organisation's supplier of a payment: the one that knows the counterparty's IBAN, else the one of that name. */
export async function supplierOf(q: Db, organisationId: string, mv: Pick<MovementRecord, "counterparty" | "counterpartyIban">) {
  const r = await q.query<{ id: string; name: string; email: string | null }>(
    `SELECT id, name, email FROM (SELECT s.id, s.name, s.email, EXISTS (SELECT 1 FROM unnest(s.known_ibans) k WHERE replace(k, ' ', '') = replace($2::text, ' ', '')) AS by_iban
       FROM supplier s WHERE s.organisation_id = $1) x WHERE by_iban OR lower(name) = lower($3) ORDER BY by_iban DESC, id LIMIT 1`,
    [organisationId, mv.counterpartyIban, mv.counterparty],
  );
  return r.rows[0] ?? null;
}

/** The bank's original amount of a movement in another currency (movement.original_amount, 0004), or null. */
export async function originalAmountOf(q: Db, session: Session, movementId: string): Promise<ReadMoney | null> {
  if (!(await hasColumn(q, "movement", "original_amount_cents"))) return null; // a database before 0004
  const r = await q.query<{ cents: string | null; currency: string | null }>(
    `SELECT original_amount_cents::text AS cents, original_amount_currency AS currency FROM movement WHERE id = $1 AND entity_id = ANY($2::text[])`,
    [movementId, session.entityIds],
  );
  const row = r.rows[0];
  if (row === undefined || row.cents === null || row.currency === null) return null;
  return ReadMoney.parse({ cents: Number(row.cents), currency: row.currency });
}

/**
 * The four-detail check of a document against its payment, recomputed from the stored read (domain-document-check).
 * A total read in another currency is compared through the movement's original amount only, never converted.
 */
export async function checkOf(q: Db, session: Session, mv: MovementRecord, read: ReadValues | null): Promise<DocumentCheck> {
  const supplier = await supplierOf(q, session.organisationId, mv);
  const originalAmount = read?.total != null && read.total.currency !== mv.amount.currency ? await originalAmountOf(q, session, mv.id) : null;
  return checkDocument({ movement: mv, supplierName: supplier?.name ?? null, originalAmount }, read);
}

/** GET /v1/movements/{movementId}/documents/{documentId}: One added document and its check of the four details against the payment (Check the document, Compare). */
export async function getDocumentCheck(ctx: UseCaseContext, input: RouteInput<z.infer<typeof MovementsApi.MovementDocumentParams>, undefined, undefined>): Promise<z.infer<typeof MovementsApi.AddDocumentResponse>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const mv = await loadMovement(db.pool, session, input.params.movementId);
  if (mv === null) throw notFound();
  const doc = await loadDocument(db.pool, session, input.params.documentId, mv.entityId);
  if (doc === null) throw notFound();
  return { document: await documentView(ctx.ports, doc), check: await checkOf(db.pool, session, mv, doc.read) };
}
