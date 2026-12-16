import { z } from "zod";
import { ID_PREFIX } from "../primitives.js";
import type { StoreName } from "../primitives.js";
import { idOf } from "./primitives.js";
import { V2_ID_PREFIX } from "./records.js";
import type { V2RecordName } from "./records.js";
import { V2_ROUTE_ROWS } from "./route-table.js";

/**
 * THE VERSION 2 ROUTE TABLE: every request of section 6 of the 23 area files (docs/CONTRACT-V2.md "Requests").
 * - It is served by server/src/routes/<file>.ts, one file per service part of docs/build-plan.json.
 * - Until that file exists, server/src/core/hooks.ts serves each of its routes as a stub answering 501 not_built.
 * - When the file lands it serves EVERY route this table gives it (r.serve("METHOD /path", handler)); the stubs of
 *   that file go away the same moment. A route it leaves out answers 404 and contracts/tests/v2/served.spec.ts goes red.
 * - Bodies and answers are OPEN (any object) until the area lane freezes them by a contract change; the path
 *   parameters, the method, the action, the auth, the success status and the error words are frozen here.
 */

/** The 27 route files of the version 2 service parts (docs/build-plan.json, lanes svc-*). TOTAL. */
export const V2_ROUTE_FILES = [
  "v2-ai-cost", "v2-ai-helpers", "v2-approvals", "v2-bills-intake", "v2-bills-pay", "v2-bills-portal", "v2-budgets",
  "v2-cash", "v2-close", "v2-coding", "v2-developer", "v2-entities", "v2-expenses", "v2-intake", "v2-invoices",
  "v2-mobile-home", "v2-notices", "v2-pay-backs", "v2-purchasing", "v2-reports", "v2-security-activity",
  "v2-security-roles", "v2-security-sign-in", "v2-sheets", "v2-suppliers", "v2-sync", "v2-travel",
] as const;
export type V2RouteFile = (typeof V2_ROUTE_FILES)[number];

/**
 * Who may call:
 * - session: the signed-in person's bearer session; the core checks session, scope and `action` before the handler;
 * - open: no session (a link token, a sign-in step, an inbound webhook): the handler checks its own token;
 * - portal: a supplier's portal session; scim: a SCIM bearer token; dev_token: a developer key or token (scopes);
 * - pending: between the two steps of a sign-in.
 * For every kind but `session` the core skips its session check and the area's handler owns the check.
 */
export type V2RouteAuth = "session" | "open" | "portal" | "scim" | "dev_token" | "pending";
export type HttpMethodV2 = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface V2RouteSpec {
  operationId: string;
  method: HttpMethodV2;
  /** OpenAPI form: /v1/expenses/{expenseId}. */
  path: string;
  /** docs/spec/<area>.md that defines the request. */
  area: string;
  file: V2RouteFile;
  auth: V2RouteAuth;
  /** The right the core checks for a `session` route. null: the use case checks the subject's own right (rightNote). */
  action: string | null;
  /** The scope a dev_token route needs (developer-platform.md section 7.3), else null. */
  scope: string | null;
  /** The area file's words for the right when no single action applies. */
  rightNote: string | null;
  status: 200 | 201;
  /** The area file's In, Out and Errors cells, verbatim (cut at 300 characters). */
  input: string;
  output: string;
  errors: readonly string[];
  params?: z.ZodObject<Record<string, z.ZodType>>;
  body?: z.ZodType;
  response: z.ZodType;
}

/** A body the area lane has not frozen yet: any JSON object. */
export const V2OpenBody = z.record(z.string(), z.unknown()).describe("Open until the area lane freezes this body by a contract change; the In cell of the area file says what it holds.");
/** An answer the area lane has not frozen yet. */
export const V2Answer = z.unknown().describe("Open until the area lane freezes this answer by a contract change; the Out cell of the area file says what it holds.");

const camelToSnake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** {expenseId} → the expense id rule; a parameter that names no known store is a non-empty string. */
function paramSchema(name: string): z.ZodType {
  if (name.endsWith("Id")) {
    const store = camelToSnake(name.slice(0, -2));
    const v2 = (V2_ID_PREFIX as Record<string, string | null>)[store];
    if (typeof v2 === "string") return idOf(v2);
    const v1 = (ID_PREFIX as Record<string, string>)[store];
    if (typeof v1 === "string") return idOf(v1);
  }
  return z.string().min(1).max(200);
}

function paramsOf(path: string): z.ZodObject<Record<string, z.ZodType>> | undefined {
  const names = [...path.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1] as string);
  if (names.length === 0) return undefined;
  const shape: Record<string, z.ZodType> = {};
  for (const n of names) shape[n] = paramSchema(n);
  return z.object(shape).strict();
}

export const V2_ROUTES: readonly V2RouteSpec[] = V2_ROUTE_ROWS.map((row) => {
  const params = paramsOf(row.path);
  const hasBody = row.method === "POST" || row.method === "PUT" || row.method === "PATCH";
  return {
    ...row,
    errors: [...row.errors],
    ...(params ? { params } : {}),
    ...(hasBody ? { body: V2OpenBody } : {}),
    response: V2Answer,
  };
});

export function v2RouteKey(r: Pick<V2RouteSpec, "method" | "path">): string {
  return `${r.method} ${r.path}`;
}

export function v2RoutesOfFile(file: V2RouteFile): V2RouteSpec[] {
  return V2_ROUTES.filter((r) => r.file === file);
}

const BY_KEY = new Map(V2_ROUTES.map((r) => [v2RouteKey(r), r]));
/** The version 2 route of "METHOD /openapi/path", or undefined. */
export function v2RouteOf(key: string): V2RouteSpec | undefined {
  return BY_KEY.get(key);
}

/** Every action word a version 2 route names (for the role policies of security-roles.md). */
export const V2_ACTIONS: readonly string[] = [...new Set(V2_ROUTES.map((r) => r.action).filter((a): a is string => a !== null))].sort();

/** The record names a path parameter may point to (for scope resolvers). */
export type V2ParamRecord = V2RecordName | StoreName;
