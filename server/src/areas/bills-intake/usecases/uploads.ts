import { createHash } from "node:crypto";
import { z } from "zod";
import { notFound } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { BILL_FILE_MAX_BYTES, DIRECT_UPLOAD_FROM_BYTES, UPLOAD_LINK_MINUTES } from "../constants.js";
import { newV2Id } from "../store.js";
import { partsOf } from "./kit.js";

/**
 * POST /v1/uploads and POST /v1/uploads/{uploadId}/done (startUpload, finishUpload; bill-pay.md BILL-50): a file above
 * DIRECT_UPLOAD_FROM_BYTES and at most BILL_FILE_MAX_BYTES goes straight to the file store by a one-use signed link
 * valid UPLOAD_LINK_MINUTES. `done` reads what the store holds: its size AND its SHA-256 must equal what the client
 * declared, else the upload is refused (`invalid`) and no request ever takes it (HR-BILL-14).
 * SEAM: the files port signs reads only; a signed WRITE link (FilesPort.signedWrite + PUT /files/{key}) is a core
 * seam. Until it lands startUpload validates, then answers 501 naming it, and writes nothing.
 */
export const StartUploadBody = z
  .object({
    fileName: z.string().trim().min(1).max(200),
    contentType: z.string().min(1).max(100),
    sizeBytes: z.number().int().gt(DIRECT_UPLOAD_FROM_BYTES, `above ${DIRECT_UPLOAD_FROM_BYTES} bytes (smaller files travel in the body)`).max(BILL_FILE_MAX_BYTES, `at most ${BILL_FILE_MAX_BYTES} bytes`),
    sha256: z.string().regex(/^[0-9a-f]{64}$/, "the SHA-256 of the file, 64 lower-case hex characters"),
  })
  .strict();

type SignedWrite = (input: { key: string; contentType: string; sizeBytes: number; expiresInSeconds: number }) => Promise<{ url: string; expiresAt: string }>;

export async function startUpload(ctx: UseCaseContext, body: z.infer<typeof StartUploadBody>) {
  const { session, sql } = partsOf(ctx);
  const signedWrite = (ctx.ports.files as unknown as { signedWrite?: SignedWrite }).signedWrite;
  if (typeof signedWrite !== "function") throw new ApiFailure("not_built", "the file store cannot sign an upload link yet (core seam: FilesPort.signedWrite and PUT /files/{key})");
  const id = newV2Id("upl");
  const safe = body.fileName.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+/, "").slice(0, 120) || "file";
  const key = `uploads/${session.organisationId}/${id}/${safe}`;
  const link = await signedWrite.call(ctx.ports.files, { key, contentType: body.contentType, sizeBytes: body.sizeBytes, expiresInSeconds: UPLOAD_LINK_MINUTES * 60 });
  await sql(
    `INSERT INTO upload (id, organisation_id, file_key, size_bytes, content_type, sha256, state, expires_at) VALUES ($1, $2, $3, $4, $5, $6, 'waiting', $7::timestamptz)`,
    [id, session.organisationId, key, body.sizeBytes, body.contentType, body.sha256, link.expiresAt],
  );
  return { id, uploadId: id, url: link.url, expiresAt: link.expiresAt };
}

export async function finishUpload(ctx: UseCaseContext, uploadId: string) {
  const { session, sql } = partsOf(ctx);
  const up = (await sql<{ file_key: string; size_bytes: string; sha256: string; state: string }>(
    `SELECT file_key, size_bytes::text AS size_bytes, sha256, state FROM upload WHERE id = $1 AND organisation_id = $2`, [uploadId, session.organisationId],
  ))[0];
  if (up === undefined) throw notFound();
  if (up.state === "received") return { id: uploadId, uploadId, state: "received" };
  if (up.state !== "waiting") throw new ApiFailure("invalid", `this upload is ${up.state}`, { fields: [{ path: "/params/uploadId", problem: up.state }] });
  let bytes: Uint8Array;
  try {
    bytes = await ctx.ports.files.get(up.file_key);
  } catch {
    throw new ApiFailure("invalid", "the file store holds nothing for this upload yet", { fields: [{ path: "/params/uploadId", problem: "nothing uploaded" }] });
  }
  const sizeOk = bytes.length === Number(up.size_bytes);
  const hashOk = createHash("sha256").update(bytes).digest("hex") === up.sha256;
  if (!sizeOk || !hashOk) {
    await sql(`UPDATE upload SET state = 'refused' WHERE id = $1`, [uploadId]);
    throw new ApiFailure("invalid", `the stored file differs from what was declared (${sizeOk ? "" : "size"}${!sizeOk && !hashOk ? " and " : ""}${hashOk ? "" : "sha256"})`, { fields: [{ path: "/params/uploadId", problem: sizeOk ? "sha256" : "size" }] });
  }
  await sql(`UPDATE upload SET state = 'received' WHERE id = $1`, [uploadId]);
  return { id: uploadId, uploadId, state: "received" };
}
