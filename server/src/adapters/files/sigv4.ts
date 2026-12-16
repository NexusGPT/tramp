import { createHash, createHmac } from "node:crypto";
import { uriEncode } from "./keys.js";

/**
 * AWS Signature Version 4 for S3-compatible stores (AWS, Cloudflare R2, Scaleway, MinIO, rclone).
 * Two shapes: a signed request (Authorization header) and a presigned GET link (query string).
 */

export interface S3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
}

const ALGORITHM = "AWS4-HMAC-SHA256";
export const UNSIGNED_PAYLOAD = "UNSIGNED-PAYLOAD";

export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmac(key: Uint8Array | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

/** 20261117T091200Z and 20261117 for an instant. */
export function amzDates(at: Date): { amzDate: string; dateStamp: string } {
  const amzDate = at.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return { amzDate, dateStamp: amzDate.slice(0, 8) };
}

function scopeOf(dateStamp: string, region: string): string {
  return `${dateStamp}/${region}/s3/aws4_request`;
}

function signature(creds: S3Credentials, dateStamp: string, stringToSign: string): string {
  const kDate = hmac(`AWS4${creds.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, creds.region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  return createHmac("sha256", kSigning).update(stringToSign).digest("hex");
}

function canonicalQuery(params: Array<[string, string]>): string {
  return params
    .map(([k, v]) => [uriEncode(k), uriEncode(v)] as const)
    .sort(([ak, av], [bk, bv]) => (ak === bk ? (av < bv ? -1 : 1) : ak < bk ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

/**
 * Headers for one signed request. `encodedPath` is the URL path already encoded segment by segment;
 * `payloadHash` is sha256Hex(body) for a PUT, sha256Hex("") for a GET.
 */
export function signedHeaders(input: {
  creds: S3Credentials;
  method: "GET" | "PUT" | "HEAD" | "DELETE";
  host: string;
  encodedPath: string;
  payloadHash: string;
  extraHeaders?: Record<string, string>;
  at: Date;
}): Record<string, string> {
  const { amzDate, dateStamp } = amzDates(input.at);
  const headers: Record<string, string> = {
    host: input.host,
    "x-amz-content-sha256": input.payloadHash,
    "x-amz-date": amzDate,
  };
  for (const [k, v] of Object.entries(input.extraHeaders ?? {})) headers[k.toLowerCase()] = v.trim();
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers[n]}\n`).join("");
  const signedNames = names.join(";");
  const canonicalRequest = [input.method, input.encodedPath, "", canonicalHeaders, signedNames, input.payloadHash].join("\n");
  const scope = scopeOf(dateStamp, input.creds.region);
  const stringToSign = [ALGORITHM, amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const sig = signature(input.creds, dateStamp, stringToSign);
  const { host: _host, ...sent } = headers;
  return {
    ...sent,
    authorization: `${ALGORITHM} Credential=${input.creds.accessKeyId}/${scope}, SignedHeaders=${signedNames}, Signature=${sig}`,
  };
}

/** A presigned GET link: anyone holding it reads the object until it expires, nobody after. */
export function presignGet(input: {
  creds: S3Credentials;
  origin: string;
  host: string;
  encodedPath: string;
  expiresInSeconds: number;
  responseParams: Array<[string, string]>;
  at: Date;
}): string {
  const { amzDate, dateStamp } = amzDates(input.at);
  const scope = scopeOf(dateStamp, input.creds.region);
  const params: Array<[string, string]> = [
    ["X-Amz-Algorithm", ALGORITHM],
    ["X-Amz-Credential", `${input.creds.accessKeyId}/${scope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(input.expiresInSeconds)],
    ["X-Amz-SignedHeaders", "host"],
    ...input.responseParams,
  ];
  const query = canonicalQuery(params);
  const canonicalRequest = ["GET", input.encodedPath, query, `host:${input.host}\n`, "host", UNSIGNED_PAYLOAD].join("\n");
  const stringToSign = [ALGORITHM, amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const sig = signature(input.creds, dateStamp, stringToSign);
  return `${input.origin}${input.encodedPath}?${query}&X-Amz-Signature=${sig}`;
}
