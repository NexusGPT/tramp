import { ApiFailure, brusselsDateTime } from "../../ports/index.js";
import type { FilesPort } from "../../ports/index.js";
import { assertKey, assertLifetime, attachmentDisposition, encodeKeyPath } from "./keys.js";
import { regionOf, type S3Config, type S3Deps } from "./s3-settings.js";
import { presignGet, sha256Hex, signedHeaders, type S3Credentials } from "./sigv4.js";
import { withSignedLink } from "./service-clock.js";

export { regionOf, type S3Config, type S3Deps } from "./s3-settings.js";

/**
 * The S3-compatible store of the hosted copy (any provider: docs/HOSTING.md). Path-style addressing
 * (`<endpoint>/<bucket>/<key>`, the default: Supabase Storage, MinIO, Garage, R2) or virtual-hosted
 * (`<bucket>.<endpoint host>/<key>`, Amazon S3) by `pathStyle`. Signed with SigV4 by hand: no SDK in the
 * service's dependencies. A failed call logs the store's REAL answer
 * and refuses with `upstream_down` (`not_found` for a key the store does not hold).
 */

const DEFAULT_TIMEOUT_MS = 15_000;

/** The first `<Code>` of an S3 error body, for the refusal message (the whole body goes to the log). */
function errorCode(body: string): string {
  return /<Code>([^<]+)<\/Code>/.exec(body)?.[1] ?? "no error code";
}

export function createS3Files(config: S3Config, deps: S3Deps = {}): FilesPort {
  const given = new URL(config.endpoint);
  const pathStyle = config.pathStyle ?? true;
  // virtual-hosted: the bucket becomes the first label of the host, and leaves the path
  const endpoint = pathStyle ? given : new URL(`${given.protocol}//${config.bucket}.${given.host}${given.pathname}`);
  const origin = endpoint.origin;
  const prefix = endpoint.pathname.replace(/\/+$/, "");
  const creds: S3Credentials = {
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region ?? regionOf(config.endpoint),
  };
  const now = deps.now ?? ((): Date => new Date());
  const doFetch = deps.fetch ?? fetch;
  const log = deps.log ?? ((line: string) => console.error(line));
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const pathOf = (key: string): string => (pathStyle ? `${prefix}/${encodeKeyPath(config.bucket)}/${encodeKeyPath(key)}` : `${prefix}/${encodeKeyPath(key)}`);

  const call = async (what: string, method: "GET" | "PUT", key: string, body?: Uint8Array, contentType?: string): Promise<Response> => {
    assertKey(key);
    const encodedPath = pathOf(key);
    const headers = signedHeaders({
      creds,
      method,
      host: endpoint.host,
      encodedPath,
      payloadHash: sha256Hex(body ?? ""),
      extraHeaders: contentType ? { "content-type": contentType } : {},
      at: now(),
    });
    let response: Response;
    try {
      response = await doFetch(`${origin}${encodedPath}`, {
        method,
        headers,
        ...(body ? { body: new Uint8Array(body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const cause = (err as Error & { cause?: Error }).cause?.message ?? (err as Error).message;
      log(`files.s3 ${what} ${key}: no answer from ${endpoint.host}: ${cause}`);
      throw new ApiFailure("upstream_down", `the file store did not answer (${what})`);
    }
    if (response.ok) return response;
    const text = await response.text().catch((e: Error) => `(body unreadable: ${e.message})`);
    log(`files.s3 ${what} ${key}: HTTP ${response.status} ${text}`);
    if (method === "GET" && response.status === 404) throw new ApiFailure("not_found", "no stored file under this key");
    throw new ApiFailure("upstream_down", `the file store refused ${what}: HTTP ${response.status} ${errorCode(text)}`);
  };

  const store: Omit<FilesPort, "getSignedLink" | "useClock"> = {
    describe: () => ({ state: "live", note: `S3-compatible store ${given.host}, bucket ${config.bucket}, ${pathStyle ? "path" : "virtual-hosted"} style` }),

    async put({ key, bytes, contentType }) {
      await call("put", "PUT", key, bytes, contentType);
    },

    async get(key) {
      const response = await call("get", "GET", key);
      return new Uint8Array(await response.arrayBuffer());
    },

    async signedRead({ key, fileName, contentType, expiresInSeconds }) {
      assertKey(key);
      assertLifetime(expiresInSeconds);
      const at = now();
      const signedAt = new Date(Math.floor(at.getTime() / 1000) * 1000);
      const url = presignGet({
        creds,
        origin,
        host: endpoint.host,
        encodedPath: pathOf(key),
        expiresInSeconds,
        responseParams: [
          ["response-content-type", contentType],
          ["response-content-disposition", attachmentDisposition(fileName)],
        ],
        at: signedAt,
      });
      return { url, expiresAt: brusselsDateTime(new Date(signedAt.getTime() + expiresInSeconds * 1000)), fileName, contentType };
    },
  };
  return withSignedLink(store, { now });
}
