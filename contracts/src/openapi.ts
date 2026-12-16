import { z } from "zod";
import { ERROR_STATUS } from "./errors.js";
import { NAMED_SCHEMAS } from "./named-schemas.js";
import type { ErrorCode } from "./errors.js";
import { ROUTES } from "./routes.js";
import type { ParamShape, RouteSpec } from "./routes.js";

/**
 * Generates the interface description (OpenAPI 3.1) from the route table, and from nothing else.
 * OpenAPI 3.1 uses JSON Schema 2020-12, so a nullable field is a union with null, never `nullable: true`
 * (REF api-surface-contract.md "Version keyword drift").
 */

export const OPENAPI_VERSION = "3.1.0";
export const API_TITLE = "tramp";

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

function isJsonObject(value: Json | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toJson(value: unknown): Json {
  const parsed: Json = JSON.parse(JSON.stringify(value));
  return parsed;
}

function schemaOf(schema: z.ZodType, io: "input" | "output"): JsonObject {
  const raw = toJson(z.toJSONSchema(schema, { target: "draft-2020-12", io, unrepresentable: "any" }));
  if (!isJsonObject(raw)) throw new Error("toJSONSchema did not return an object");
  const { $schema: _drop, ...rest } = raw;
  return rest;
}

/**
 * Named components: the shared views plus every route's body and response, so the generated iPhone client
 * gets named types (Money, TodoItem, BillDetail...). One schema object = one name; reuse keeps the first name.
 */
function componentNames(): Map<z.ZodType, string> {
  const names = new Map<z.ZodType, string>();
  const put = (schema: z.ZodType, name: string) => {
    if (!names.has(schema)) names.set(schema, name);
  };
  for (const [name, schema] of Object.entries(NAMED_SCHEMAS)) put(schema, name);
  for (const r of ROUTES) {
    put(r.response, `${upperFirst(r.operationId)}Response`);
    if (r.body) put(r.body, `${upperFirst(r.operationId)}Body`);
  }
  return names;
}

function upperFirst(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function components(names: Map<z.ZodType, string>): JsonObject {
  const registry = z.registry<{ id: string }>();
  for (const [schema, id] of names) registry.add(schema, { id });
  const out = toJson(z.toJSONSchema(registry, { target: "draft-2020-12", unrepresentable: "any", uri: (id) => `#/components/schemas/${id}` }));
  if (!isJsonObject(out) || !isJsonObject(out.schemas)) throw new Error("registry conversion failed");
  const clean: JsonObject = {};
  for (const [id, schema] of Object.entries(out.schemas)) {
    if (!isJsonObject(schema)) continue;
    const { $schema: _s, $id: _i, ...rest } = schema;
    clean[id] = rest;
  }
  return clean;
}

function refTo(names: Map<z.ZodType, string>, schema: z.ZodType): JsonObject {
  const id = names.get(schema);
  if (id === undefined) throw new Error("schema without a component name");
  return { $ref: `#/components/schemas/${id}` };
}

function parametersOf(route: RouteSpec): Json[] {
  const out: Json[] = [];
  const add = (where: "path" | "query", obj: ParamShape | undefined) => {
    if (!obj) return;
    for (const [name, fieldSchema] of Object.entries(obj.shape)) {
      const optional = fieldSchema.safeParse(undefined).success;
      const param: JsonObject = {
        name,
        in: where,
        required: where === "path" ? true : !optional,
        schema: schemaOf(fieldSchema, "input"),
      };
      const description = fieldSchema.description;
      if (description) param.description = description;
      out.push(param);
    }
  };
  add("path", route.params);
  add("path", route.restOfPath);
  add("query", route.query);
  return out;
}

function errorResponses(route: RouteSpec): JsonObject {
  const codes: ErrorCode[] =
    route.auth === "open" ? ["invalid", "not_allowed", ...(route.restOfPath ? (["not_found"] as const) : []), "upstream_down", "not_built", "internal"] : ["invalid", "signed_out", "not_allowed", "not_found", "conflict", "upstream_down", "not_built", "internal"];
  const out: JsonObject = {};
  for (const code of codes) {
    const status = String(ERROR_STATUS[code]);
    const existing = out[status];
    const list = isJsonObject(existing) && typeof existing.description === "string" ? `${existing.description}, ${code}` : code;
    out[status] = {
      description: list,
      content: { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } },
    };
  }
  return out;
}

export function buildOpenApi(version: string): JsonObject {
  const names = componentNames();
  const paths: JsonObject = {};
  for (const route of ROUTES) {
    const existing = paths[route.path];
    const item: JsonObject = isJsonObject(existing) ? existing : {};
    const op: JsonObject = {
      operationId: route.operationId,
      summary: route.summary,
      tags: [route.file],
      "x-tramp-route-file": `server/src/routes/${route.file}.ts`,
      "x-tramp-use-case": route.useCase === null ? null : `server/src/usecases/${route.useCase}.ts`,
      "x-tramp-action": route.action,
      responses: {
        [String(route.status)]: {
          description: "Success",
          content:
            route.responseType === undefined
              ? { "application/json": { schema: refTo(names, route.response) } }
              : { [route.responseType]: { schema: { type: "string", format: "binary" } } },
        },
        ...errorResponses(route),
      },
    };
    if (route.auth === "open") op.security = [];
    const params = parametersOf(route);
    if (params.length > 0) op.parameters = params;
    if (route.body) {
      op.requestBody = { required: true, content: { "application/json": { schema: refTo(names, route.body) } } };
    }
    item[route.method.toLowerCase()] = op;
    paths[route.path] = item;
  }
  return {
    openapi: OPENAPI_VERSION,
    info: {
      title: API_TITLE,
      version,
      description:
        "tramp's service. Generated from contracts/src/routes.ts. Money is integer cents + EUR; dates ISO 8601 Europe/Brussels; ids prefixed by store; errors use one vocabulary (docs/CONTRACT.md).",
      license: { name: "MIT", identifier: "MIT" },
    },
    security: [{ session: [] }],
    paths,
    components: {
      securitySchemes: {
        session: { type: "http", scheme: "bearer", description: "The signed-in person's session token (POST /v1/auth/session)." },
      },
      schemas: components(names),
    },
  };
}
