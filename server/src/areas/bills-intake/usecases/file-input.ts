import { createHash } from "node:crypto";
import { z } from "zod";
import { notFound } from "../../../core/index.js";
import type { Ports } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { DIRECT_UPLOAD_FROM_BYTES } from "../constants.js";
import { idOf } from "../input.js";
import type { Sql } from "../store.js";

/**
 * A file field of this part: the bytes in the JSON body (at most DIRECT_UPLOAD_FROM_BYTES), or `uploadId` of an
 * upload that is `received` (finishUpload checked its size and SHA-256). An upload that is waiting, refused or used
 * is refused (`invalid`): no request takes a file whose stored bytes were not checked (HR-BILL-14).
 */
export const FileField = z.union([
  z.object({ fileName: z.string().min(1).max(200), contentType: z.string().min(1).max(100), contentBase64: z.string().min(1) }).strict(),
  z.object({ uploadId: idOf("upl") }).strict(),
]);
export type FileField = z.infer<typeof FileField>;

export interface TakenFile {
  fileName: string;
  contentType: string;
  bytes: Uint8Array;
  uploadId: string | null;
}

export async function takeFile(sql: Sql, ports: Ports, organisationId: string, field: FileField): Promise<TakenFile> {
  if ("contentBase64" in field) {
    const text = field.contentBase64.replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text)) throw new ApiFailure("invalid", "the file is not base64", { fields: [{ path: "/body/file/contentBase64", problem: "not base64" }] });
    const bytes = new Uint8Array(Buffer.from(text, "base64"));
    if (bytes.length === 0 || bytes.length > DIRECT_UPLOAD_FROM_BYTES) {
      throw new ApiFailure("invalid", `the file holds ${bytes.length} bytes; in the body 1 to ${DIRECT_UPLOAD_FROM_BYTES}, above that by upload`, { fields: [{ path: "/body/file", problem: "size" }] });
    }
    return { fileName: field.fileName, contentType: field.contentType, bytes, uploadId: null };
  }
  const up = (await sql<{ file_key: string; content_type: string; state: string; sha256: string }>(
    `SELECT file_key, content_type, state, sha256 FROM upload WHERE id = $1 AND organisation_id = $2 FOR UPDATE`, [field.uploadId, organisationId],
  ))[0];
  if (up === undefined) throw notFound();
  if (up.state !== "received") throw new ApiFailure("invalid", `this upload is ${up.state}: only a received upload is taken`, { fields: [{ path: "/body/file/uploadId", problem: up.state }] });
  const bytes = await ports.files.get(up.file_key);
  if (createHash("sha256").update(bytes).digest("hex") !== up.sha256) throw new ApiFailure("invalid", "the stored file no longer matches its sha256", { fields: [{ path: "/body/file/uploadId", problem: "hash" }] });
  const fileName = up.file_key.slice(up.file_key.lastIndexOf("/") + 1);
  return { fileName, contentType: up.content_type, bytes, uploadId: field.uploadId };
}

/** Marks an upload used by a record, so no second request takes it. */
export async function markUsed(sql: Sql, uploadId: string | null, usedByType: string, usedById: string): Promise<void> {
  if (uploadId === null) return;
  await sql(`UPDATE upload SET state = 'used', used_by_type = $2, used_by_id = $3 WHERE id = $1`, [uploadId, usedByType, usedById]);
}
