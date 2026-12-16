import { ReadValues } from "@tramp/contracts";
import type { MovementsApi } from "@tramp/contracts";
import type { z } from "zod";
import { documentFileKey } from "../adapters/files/keys.js";
import { documentsWithSha256, fileSha256, recordDocumentSha256 } from "../core/document-hash.js";
import { dbOf, newId, notFound, sessionOf } from "../core/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";
import { checkOf, documentView, loadDocument } from "./get-document-check.js";
import { loadMovement } from "./list-movements.js";

/** docs/CONSTANTS.md C19 MAX_UPLOAD_BYTES: 10 MB per photo or file, counted on the decoded bytes. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** The file's bytes, or `invalid` naming the field: Buffer.from would silently drop characters that are not base64. */
function bytesOf(contentBase64: string): Uint8Array {
  const compact = contentBase64.replace(/\s+/g, "");
  if (!BASE64.test(compact)) throw new ApiFailure("invalid", "the file is not base64", { fields: [{ path: "file.contentBase64", problem: "not base64" }] });
  const bytes = Buffer.from(compact, "base64");
  if (bytes.length === 0) throw new ApiFailure("invalid", "the file is empty", { fields: [{ path: "file.contentBase64", problem: "empty" }] });
  if (bytes.length > MAX_UPLOAD_BYTES) {
    throw new ApiFailure("invalid", `the file is over ${MAX_UPLOAD_BYTES} bytes`, { fields: [{ path: "file.contentBase64", problem: "too large" }] });
  }
  return new Uint8Array(bytes);
}

/**
 * POST /v1/movements/{movementId}/documents: Add a photo or file and check its four details against the payment.
 * Writes no pair (docs/CONTRACT.md "## Interpretations" 2): only a person's Match and close does.
 * Order: the same file already stored answers that document (alreadyInTramp); else read first (a reader that is down
 * writes nothing), then the file, then the document row.
 */
export async function addDocument(ctx: UseCaseContext, input: RouteInput<z.infer<typeof MovementsApi.MovementParams>, undefined, z.infer<typeof MovementsApi.AddDocumentBody>>): Promise<z.infer<typeof MovementsApi.AddDocumentResponse>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const mv = await loadMovement(db.pool, session, input.params.movementId);
  if (mv === null) throw notFound();
  const { file, source } = input.body;
  const bytes = bytesOf(file.contentBase64);
  const sha256 = fileSha256(bytes);
  // the same bytes already stored for this company: that document, nothing read, stored or written (CS-1, EXT-03)
  const [same] = await documentsWithSha256(db.pool, db.pool, { entityIds: [mv.entityId], sha256 });
  const known = same === undefined ? null : await loadDocument(db.pool, session, same.id, mv.entityId);
  if (known !== null) return { document: await documentView(ctx.ports, known), check: await checkOf(db.pool, session, mv, known.read), alreadyInTramp: true };
  // upstream_down and invalid from the reader propagate as they are (adapter-reader result, "For wave 2")
  const read = ReadValues.parse(await ctx.ports.reader.read({ kind: "document", bytes, contentType: file.contentType, fileName: file.fileName }));
  const id = newId("document");
  const fileKey = documentFileKey(mv.entityId, id, file.fileName);
  await ctx.ports.files.put({ key: fileKey, bytes, contentType: file.contentType });
  await db.pool.query(
    `INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, read, created_by, created_at)
     SELECT $1, m.entity_id, $3, $4, $5, $6, $7::jsonb, $8, $9 FROM movement m WHERE m.id = $2 AND m.entity_id = ANY($10::text[])`,
    [id, mv.id, fileKey, file.fileName, file.contentType, source, JSON.stringify(read), session.personId, ctx.ports.clock.now(), session.entityIds],
  );
  await recordDocumentSha256(db.pool, { documentId: id, sha256 }); // the same-file check above (0004)
  // read back what was written: the answer is the stored record, never the request echoed
  const doc = await loadDocument(db.pool, session, id, mv.entityId);
  if (doc === null) throw new ApiFailure("internal", `addDocument: document ${id} not found right after its insert`);
  return { document: await documentView(ctx.ports, doc), check: await checkOf(db.pool, session, mv, doc.read) };
}
