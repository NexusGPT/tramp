// The MyBanx subset tramp registers on the platform as its bank connection.
// One definition, used by build-mybanx-openapi.mjs (writes the file) and check-mybanx-openapi.mjs (proves it).
// Source: MyBanx's own interface description, saved unchanged in source/ by whoever builds the file (not in this repository).

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const SOURCE_FILE = join(HERE, "source", "mybanx-swagger-v2.json");
export const OUTPUT_FILE = join(HERE, "mybanx.openapi.json");

/** The only calls tramp may make through the connection: three reads and ONE single payment (direct access, own company). */
export const OPERATIONS = [
  { path: "/v2/companies/bankaccounts", method: "get", operationId: "ListBankAccounts" },
  { path: "/v2/bankaccounts/{bankAccountId}/transactions/pages/{pageId}", method: "get", operationId: "ListTransactions" },
  { path: "/v2/pilot", method: "get", operationId: "GetPilotMessage" },
  { path: "/v2/bankaccounts/{bankAccountId}/payment", method: "post", operationId: "CreatePayment" },
];

export const HTTP_METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];

export function readSource() {
  const bytes = readFileSync(SOURCE_FILE);
  return { doc: JSON.parse(bytes.toString("utf8")), sha256: createHash("sha256").update(bytes).digest("hex") };
}

/** Every local "$ref" string inside a value. */
export function refsIn(value, out = new Set()) {
  if (Array.isArray(value)) {
    for (const v of value) refsIn(v, out);
  } else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === "$ref" && typeof v === "string") out.add(v);
      else refsIn(v, out);
    }
  }
  return out;
}

/** "#/components/schemas/X" -> ["schemas", "X"]; anything else is refused. */
export function componentOf(ref) {
  const m = /^#\/components\/([^/]+)\/([^/]+)$/.exec(ref);
  if (m === null) throw new Error(`unsupported $ref ${ref}`);
  return [m[1], m[2]];
}

/** Builds the subset from the source: operations copied as they are, components reduced to what they reach. */
export function buildSubset(source, sourceSha256) {
  const paths = {};
  for (const op of OPERATIONS) {
    const item = source.paths?.[op.path]?.[op.method];
    if (item === undefined) throw new Error(`source has no ${op.method.toUpperCase()} ${op.path}`);
    if (item.operationId !== op.operationId) throw new Error(`${op.path}: operationId ${item.operationId}, expected ${op.operationId}`);
    paths[op.path] = { ...(paths[op.path] ?? {}), [op.method]: structuredClone(item) };
  }

  // components: transitive closure of the $refs the operations reach
  const components = {};
  const seen = new Set();
  const queue = [...refsIn(paths)];
  while (queue.length > 0) {
    const ref = queue.shift();
    if (seen.has(ref)) continue;
    seen.add(ref);
    const [kind, name] = componentOf(ref);
    const def = source.components?.[kind]?.[name];
    if (def === undefined) throw new Error(`source lacks ${ref}`);
    components[kind] = { ...(components[kind] ?? {}), [name]: structuredClone(def) };
    for (const r of refsIn(def)) queue.push(r);
  }

  // security schemes the operations name
  const schemes = new Set();
  for (const op of OPERATIONS) for (const req of paths[op.path][op.method].security ?? source.security ?? []) for (const k of Object.keys(req)) schemes.add(k);
  for (const k of [...schemes].sort()) {
    const def = source.components?.securitySchemes?.[k];
    if (def === undefined) throw new Error(`source lacks security scheme ${k}`);
    components.securitySchemes = { ...(components.securitySchemes ?? {}), [k]: structuredClone(def) };
  }
  for (const kind of Object.keys(components)) components[kind] = sortKeys(components[kind]);

  const usedTags = new Set(OPERATIONS.flatMap((op) => paths[op.path][op.method].tags ?? []));
  const tags = (source.tags ?? []).filter((t) => usedTags.has(t.name)).map((t) => structuredClone(t));

  return {
    openapi: source.openapi,
    info: structuredClone(source.info),
    servers: structuredClone(source.servers),
    paths,
    components,
    tags,
    "x-tramp-subset": {
      source: "connectors/nexus/source/mybanx-swagger-v2.json (MyBanx's own description, saved 14 Dec 2026)",
      sourceSha256,
      operations: OPERATIONS.map((op) => `${op.method.toUpperCase()} ${op.path} ${op.operationId}`),
      note: "Only these calls. Every operation and component is copied unchanged from the source; nothing else of MyBanx is reachable through this connection.",
    },
  };
}

function sortKeys(obj) {
  return Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));
}

export function serialise(doc) {
  return `${JSON.stringify(doc, null, 2)}\n`;
}
