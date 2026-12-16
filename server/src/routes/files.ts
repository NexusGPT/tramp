import { downloadHeaders, isLinkedFiles } from "../adapters/files/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { ApiFailure } from "../ports/index.js";

/**
 * GET /files/{key} (open, docs/CONTRACT-DELTAS.md 11): the signed links of the disk and postgres stores.
 * The key is the rest of the path (Fastify's "*"). The store checks the link exactly as it signed it:
 * an unsafe or malformed key → invalid · a wrong signature or a past expiry → not_allowed · no such file → not_found.
 * An S3 store's links go to the store itself, so on such a copy this route finds nothing.
 */
const REFUSAL = {
  malformed: ["invalid", "this file link is not well formed"],
  bad_signature: ["not_allowed", "this file link is not valid"],
  expired: ["not_allowed", "this file link has expired"],
  missing: ["not_found", "no stored file under this link"],
} as const;

const WRITE_REFUSAL = {
  malformed: ["invalid", "this upload link is not well formed"],
  bad_signature: ["not_allowed", "this upload link is not valid"],
  expired: ["not_allowed", "this upload link has expired"],
  used: ["not_allowed", "this upload link was already used"],
  type: ["not_allowed", "the file is not of the type this link was signed for"],
  size: ["invalid", "the file is not of the size this link was signed for"],
} as const;

export default function routes(r: RouteRegistrar): void {
  // a large upload's bytes through the one-use write link the store signed (svc-bills-intake startUpload, HR-BILL-14)
  r.serve("PUT /files/{key}", async (request) => {
    const files = r.ports.files;
    if (!isLinkedFiles(files)) throw new ApiFailure("not_found", "this copy's uploads go to its file store");
    const body = request.body;
    if (!(body instanceof Uint8Array)) throw new ApiFailure("invalid", "the body is the file's bytes", { fields: [{ path: "body", problem: "no bytes" }] });
    const written = await files.accept(request.url, new Uint8Array(body), String(request.headers["content-type"] ?? ""));
    if (!written.ok) {
      const [code, message] = WRITE_REFUSAL[written.why];
      throw new ApiFailure(code, message);
    }
    return { key: written.key, sizeBytes: written.sizeBytes };
  });
  r.serve("GET /files/{key}", async (request, reply) => {
    const files = r.ports.files;
    if (!isLinkedFiles(files)) throw new ApiFailure("not_found", "this copy's files are served by its file store");
    const opened = await files.open(request.url);
    if (!opened.ok) {
      const [code, message] = REFUSAL[opened.why];
      throw new ApiFailure(code, message);
    }
    return reply.code(200).headers(downloadHeaders(opened)).send(Buffer.from(opened.bytes));
  });
}
