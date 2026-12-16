import { z } from "zod";
import { buildOpenApi as buildOpenApiV1 } from "../openapi.js";
import { V2ApiError, V2_ERROR_STATUS } from "./errors.js";
import type { V2ErrorCode } from "./errors.js";
import { Money, Rate, SignedMoney } from "./money.js";
import { JsonValue } from "./primitives.js";
import { V2_RECORDS } from "./records.js";
import { V2Answer, V2OpenBody, V2_ROUTES } from "./routes.js";
import type { V2RouteSpec } from "./routes.js";

/**
 * The interface description of version 1 AND version 2, generated from the two route tables and nothing else.
 * Version 2 operations carry no `tags` (server/tests/contract.spec.ts CT-002 compares the tag list with the route
 * files on disk); they name their file in `x-tramp-route-file` and their area in `x-tramp-area`.
 * An open version 2 route declares `security: [{}]` (an empty requirement: anonymous allowed), because CT-004 reads
 * `security: []` as "one of the seven open version 1 routes".
 */

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

const isObject = (v: Json | undefined): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);
const toJson = (v: unknown): Json => JSON.parse(JSON.stringify(v)) as Json;
const pascal = (s: string) => s.split("_").map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");

/** Named components of version 2. A record whose name version 1 already uses (Role) takes the suffix "Record". */
function v2Components(taken: ReadonlySet<string>): Map<z.ZodType, string> {
  const names = new Map<z.ZodType, string>();
  names.set(V2ApiError, "V2ApiError");
  names.set(Money, "MoneyAnyCurrency");
  names.set(SignedMoney, "SignedMoney");
  names.set(Rate, "Rate");
  names.set(JsonValue, "JsonValue");
  names.set(V2OpenBody, "V2OpenBody");
  names.set(V2Answer, "V2Answer");
  for (const [record, schema] of Object.entries(V2_RECORDS)) names.set(schema, taken.has(pascal(record)) ? `${pascal(record)}Record` : pascal(record));
  return names;
}

function componentSchemas(names: Map<z.ZodType, string>): JsonObject {
  const registry = z.registry<{ id: string }>();
  for (const [schema, id] of names) registry.add(schema, { id });
  const out = toJson(z.toJSONSchema(registry, { target: "draft-2020-12", unrepresentable: "any", uri: (id) => `#/components/schemas/${id}` }));
  if (!isObject(out) || !isObject(out.schemas)) throw new Error("registry conversion failed");
  const clean: JsonObject = {};
  for (const [id, schema] of Object.entries(out.schemas)) {
    if (!isObject(schema)) continue;
    const { $schema: _s, $id: _i, ...rest } = schema;
    clean[id] = rest;
  }
  return clean;
}

function paramSchema(schema: z.ZodType): JsonObject {
  const raw = toJson(z.toJSONSchema(schema, { target: "draft-2020-12", io: "input", unrepresentable: "any" }));
  if (!isObject(raw)) throw new Error("toJSONSchema did not return an object");
  const { $schema: _drop, ...rest } = raw;
  return rest;
}

const ref = (id: string): JsonObject => ({ $ref: `#/components/schemas/${id}` });

function errorResponses(route: V2RouteSpec): JsonObject {
  const codes: V2ErrorCode[] = ["invalid", "not_allowed", "not_found", "conflict", "upstream_down", "not_built", "internal"];
  if (route.auth !== "open") codes.splice(1, 0, "signed_out");
  if (route.errors.includes("needs_ai_key")) codes.push("needs_ai_key");
  const out: JsonObject = {};
  for (const code of codes) {
    const status = String(V2_ERROR_STATUS[code]);
    const existing = out[status];
    const list = isObject(existing) && typeof existing.description === "string" ? `${existing.description}, ${code}` : code;
    out[status] = { description: list, content: { "application/json": { schema: ref("V2ApiError") } } };
  }
  return out;
}

const SECURITY: Record<V2RouteSpec["auth"], Json | undefined> = {
  session: undefined,
  open: [{}],
  portal: [{ portalSession: [] }],
  scim: [{ scimToken: [] }],
  dev_token: [{ devToken: [] }],
  pending: [{ pendingSignIn: [] }],
};

function v2Operation(route: V2RouteSpec): JsonObject {
  const op: JsonObject = {
    operationId: route.operationId,
    summary: route.output ? `${route.output}`.slice(0, 160) : route.operationId,
    description: `In: ${route.input || "—"}\n\nOut: ${route.output || "—"}${route.rightNote ? `\n\nRight: ${route.rightNote}` : ""}`,
    "x-tramp-area": `docs/spec/${route.area}.md`,
    "x-tramp-route-file": `server/src/routes/${route.file}.ts`,
    "x-tramp-action": route.action,
    "x-tramp-auth": route.auth,
    "x-tramp-shape": "open",
    responses: {
      [String(route.status)]: { description: "Success", content: { "application/json": { schema: ref("V2Answer") } } },
      ...errorResponses(route),
    },
  };
  if (route.scope) op["x-tramp-scope"] = route.scope;
  const security = SECURITY[route.auth];
  if (security !== undefined) op.security = security;
  if (route.params) {
    op.parameters = Object.entries(route.params.shape).map(([name, schema]) => ({ name, in: "path", required: true, schema: paramSchema(schema) }));
  }
  if (route.body) op.requestBody = { required: false, content: { "application/json": { schema: ref("V2OpenBody") } } };
  return op;
}

/** Version 1's document plus every version 2 route, record and error shape. */
export function buildOpenApiV2(version: string): JsonObject {
  const doc = buildOpenApiV1(version) as JsonObject;
  const paths = doc.paths;
  const components = doc.components;
  if (!isObject(paths) || !isObject(components) || !isObject(components.schemas) || !isObject(components.securitySchemes)) {
    throw new Error("the version 1 document has no paths or components");
  }
  for (const route of V2_ROUTES) {
    const item = isObject(paths[route.path]) ? (paths[route.path] as JsonObject) : {};
    const method = route.method.toLowerCase();
    if (item[method] !== undefined) throw new Error(`${route.method} ${route.path} is described twice (version 1 and version 2)`);
    item[method] = v2Operation(route);
    paths[route.path] = item;
  }
  const v2 = componentSchemas(v2Components(new Set(Object.keys(components.schemas))));
  for (const [id, schema] of Object.entries(v2)) {
    if (components.schemas[id] !== undefined) throw new Error(`component ${id} is named by version 1 and version 2`);
    components.schemas[id] = schema;
  }
  components.securitySchemes.portalSession = { type: "http", scheme: "bearer", description: "A supplier's portal session (bill-pay.md, the supplier portal)." };
  components.securitySchemes.scimToken = { type: "http", scheme: "bearer", description: "The organisation's SCIM token (security-roles.md)." };
  components.securitySchemes.devToken = { type: "http", scheme: "bearer", description: "A developer key or token with scopes (developer-platform.md)." };
  components.securitySchemes.pendingSignIn = { type: "http", scheme: "bearer", description: "The token between the two steps of a sign-in (security-roles.md)." };
  const info = doc.info;
  if (isObject(info)) info.description = `${String(info.description)} Version 2 routes come from contracts/src/v2/route-table.ts (docs/CONTRACT-V2.md); their bodies and answers are open until each area freezes them.`;
  return doc;
}
