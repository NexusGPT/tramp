import { Readable } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";

/**
 * Two body parsers the version 2 parts asked for (docs/CORE-SEAMS-V2.md, svc-notices and svc-developer):
 * 1. the raw body of every call to /v1/inbound/* (Slack and Teams sign the exact bytes), kept beside the parsed one;
 * 2. application/x-www-form-urlencoded (the OAuth token endpoint, Slack's slash commands): parsed into an object of
 *    strings, the last value winning for a repeated name.
 */
export const RAW_BODY_PREFIX = "/v1/inbound/";
const raw = new WeakMap<FastifyRequest, string>();

/** The exact body text of a call under /v1/inbound/, or undefined for any other call. */
export const rawBodyOf = (request: FastifyRequest): string | undefined => raw.get(request);

/** A large upload through a signed write link (PUT /files/{key}): bill-pay.md BILL_FILE_MAX_BYTES, 50 MB. */
export const FILE_WRITE_MAX_BYTES = 50 * 1024 * 1024;

export function addBodyParsers(app: FastifyInstance): void {
  // 3. any other content type: the raw bytes, for PUT /files/{key} only; every other route still refuses it (415 → invalid)
  app.addContentTypeParser("*", { parseAs: "buffer", bodyLimit: FILE_WRITE_MAX_BYTES }, (request, body, done) => {
    if (request.method === "PUT" && request.url.startsWith("/files/")) return done(null, body);
    done(Object.assign(new Error(`Unsupported Media Type: ${String(request.headers["content-type"])}`), { statusCode: 415 }));
  });
  app.addHook("preParsing", async (request, _reply, payload) => {
    if (!request.url.startsWith(RAW_BODY_PREFIX)) return payload;
    const chunks: Buffer[] = [];
    for await (const chunk of payload) chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : (chunk as Buffer));
    const bytes = Buffer.concat(chunks);
    raw.set(request, bytes.toString("utf8"));
    // the same bytes again for the parser; Fastify compares this length with content-length
    return Object.assign(Readable.from([bytes]), { receivedEncodedLength: bytes.length });
  });
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_request, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(typeof body === "string" ? body : body.toString("utf8"))));
  });
}
