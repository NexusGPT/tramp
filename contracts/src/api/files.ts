import { z } from "zod";

/**
 * GET /files/{key} (open): a file of the disk or postgres store, through a signed link tramp issued
 * (`SignedFileLink.url`). `key` is the REST of the path and may hold slashes (`<entityId>/<documentId>/<file>`);
 * the service serves it with Fastify's wildcard. The link's own query carries the expiry, the name, the type and
 * the signature: a wrong signature or a past expiry is `not_allowed`, an unsafe key `invalid`, an absent file
 * `not_found`. An S3 store's links go to the store itself; there the route answers `not_found`.
 */
export const FilePath = z
  .object({ key: z.string().min(1).max(512).describe("The storage key, the rest of the path (slashes kept).") })
  .strict();
export const FileLinkQuery = z
  .object({
    e: z.string().regex(/^\d+$/).describe("Expiry, Unix seconds."),
    n: z.string().min(1).describe("File name for the download."),
    t: z.string().min(1).describe("Content type."),
    s: z.string().min(1).describe("Signature (HMAC of key, expiry, name, type)."),
  })
  .strict();
/** The bytes of the file; `content-type` and `content-disposition` name it. */
export const FileBytes = z.string().describe("The file's bytes (binary), typed by content-type.");

/**
 * PUT /files/{key} (open): the bytes of a large upload through a one-use write link the service signed
 * (svc-bills-intake startUpload, bill-pay.md BILL-50). The body is the file itself, of exactly the signed size and
 * type; a used, changed or expired link is `not_allowed`, another size `invalid`.
 */
export const FileWriteQuery = z
  .object({
    e: z.string().regex(/^\d+$/).describe("Expiry, Unix seconds."),
    t: z.string().min(1).describe("The content type the body must have."),
    z: z.string().regex(/^\d+$/).describe("The exact size of the body, in bytes."),
    w: z.literal("put").describe("Marks a write link; a read link never writes."),
    s: z.string().min(1).describe("Signature (HMAC of PUT, key, expiry, type, size)."),
  })
  .strict();
export const FileWritten = z.object({ key: z.string(), sizeBytes: z.number().int().min(1) }).strict().describe("The file is stored under its key.");
