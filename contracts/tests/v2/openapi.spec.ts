import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CONTRACT_VERSION, ROUTES, buildOpenApi } from "../../src/index.js";
import { V2_ROUTES } from "../../src/v2/index.js";

/**
 * SPEC SOURCE: docs/CONTRACT.md "the interface description is generated from the route table"; lane contract-v2
 * Done-when 2. The package's buildOpenApi now describes version 1 AND version 2; contracts/openapi.json is its output.
 */
type Op = { operationId?: string; tags?: string[]; security?: unknown[]; "x-tramp-route-file"?: string; responses?: Record<string, unknown> };
type Doc = { paths: Record<string, Record<string, Op>>; components: { schemas: Record<string, unknown> } };

const doc = buildOpenApi(CONTRACT_VERSION) as unknown as Doc;
const COMMITTED = fileURLToPath(new URL("../../openapi.json", import.meta.url));

function op(method: string, path: string): Op | undefined {
  return doc.paths[path]?.[method.toLowerCase()];
}

describe("the interface description holds version 1 and version 2", () => {
  it("V2-OA-01 every version 1 route keeps its operation", () => {
    for (const r of ROUTES) expect(op(r.method, r.path)?.operationId, `${r.method} ${r.path}`).toBe(r.operationId);
  });

  it("V2-OA-02 every version 2 route is described, with its operation id and the route file that serves it", () => {
    for (const r of V2_ROUTES) {
      const o = op(r.method, r.path);
      expect(o?.operationId, `${r.method} ${r.path}`).toBe(r.operationId);
      expect(o?.["x-tramp-route-file"]).toBe(`server/src/routes/${r.file}.ts`);
      expect(o?.responses?.["501"], `${r.operationId} lists not_built`).toBeTruthy();
    }
  });

  it("V2-OA-03 version 2 operations carry no tags: the tag list stays the version 1 route files (server CT-002)", () => {
    for (const r of V2_ROUTES) expect(op(r.method, r.path)?.tags).toBeUndefined();
  });

  it("V2-OA-04 an open version 2 route declares an empty requirement ([{}]), a session route inherits the session", () => {
    for (const r of V2_ROUTES) {
      const security = op(r.method, r.path)?.security;
      if (r.auth === "open") expect(security, r.operationId).toEqual([{}]);
      if (r.auth === "session") expect(security, r.operationId).toBeUndefined();
    }
  });

  it("V2-OA-05 the version 2 records and error shape are named components", () => {
    for (const name of ["Expense", "Invoice", "FxRate", "MoneyAnyCurrency", "SignedMoney", "Rate", "V2ApiError"]) {
      expect(doc.components.schemas[name], name).toBeTruthy();
    }
  });

  it("V2-OA-06 contracts/openapi.json is the generated document (run `npm run openapi` after a contract change)", () => {
    expect(JSON.parse(readFileSync(COMMITTED, "utf8"))).toEqual(JSON.parse(JSON.stringify(doc)));
  });
});
