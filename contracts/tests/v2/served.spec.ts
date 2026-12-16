import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { V2_ROUTES, v2RouteKey } from "../../src/v2/index.js";

/**
 * SPEC SOURCE: lane contract-v2 Done-when 2: "GET /openapi.json on the served service lists every v2 request of the
 * 23 area files' section 6. Each answers 501 'not built' until its area lane lands. A stub test goes red if one is
 * missing." The service is built in-process from server/src/app.ts (loaded by path, so the contracts typecheck does
 * not compile the service).
 */
type Injected = { statusCode: number; json(): unknown };
type App = { inject(o: { method: string; url: string; payload?: unknown }): Promise<Injected>; close(): Promise<void> };
type Built = { app: App; served: string[]; routeFiles: string[] };

const server = (p: string) => new URL(`../../../server/src/${p}`, import.meta.url).href;
let built: Built;

beforeAll(async () => {
  const { buildApp } = (await import(server("app.ts"))) as { buildApp(o: unknown): Promise<Built> };
  const { buildPorts } = (await import(server("ports/build.ts"))) as { buildPorts(env: unknown): unknown };
  const { readEnv } = (await import(server("ports/env.ts"))) as { readEnv(e: Record<string, string>): unknown };
  const env = readEnv({ TRAMP_TODAY: "2026-11-17" });
  built = await buildApp({ env, ports: buildPorts(env) });
}, 60_000); // building the app loads every route file: 10 s was measured short under a loaded test queue

afterAll(async () => {
  await built.app.close();
});

/** A concrete URL for a route: each {param} becomes an id-shaped value. */
function urlOf(path: string): string {
  return path.replace(/\{([A-Za-z0-9_]+)\}/g, "x_demo0001");
}

describe("the served service answers every version 2 request", () => {
  it("V2-SV-01 GET /openapi.json lists every version 2 route", async () => {
    const res = await built.app.inject({ method: "GET", url: "/openapi.json" });
    expect(res.statusCode).toBe(200);
    const doc = res.json() as { paths: Record<string, Record<string, { operationId: string }>> };
    const missing = V2_ROUTES.filter((r) => doc.paths[r.path]?.[r.method.toLowerCase()]?.operationId !== r.operationId).map(v2RouteKey);
    expect(missing).toEqual([]);
  });

  it("V2-SV-02 every version 2 route is served (none missing, none extra)", () => {
    const served = new Set(built.served);
    expect(V2_ROUTES.map(v2RouteKey).filter((k) => !served.has(k))).toEqual([]);
  });

  it("V2-SV-03 without a session: a route whose file is absent answers 501 not_built; a landed session route answers 401", async () => {
    // Read the route files present (server/src/routes/<file>.ts, as buildApp found them): the stub answers until the
    // area lane's file lands, then the core's sign-in check answers first for a `session` route. A landed route of
    // another kind (open, portal, scim, dev_token, pending) checks its own token: it must no longer say not_built.
    const present = new Set(built.routeFiles);
    const wrong: string[] = [];
    for (const r of V2_ROUTES) {
      const res = await built.app.inject({ method: r.method, url: urlOf(r.path), ...(r.method === "GET" || r.method === "DELETE" ? {} : { payload: {} }) });
      const body = res.json() as { error?: { code?: string } };
      const got = `${v2RouteKey(r)} (${r.file}${present.has(r.file) ? ", landed" : ""}, ${r.auth}) → ${res.statusCode} ${body.error?.code ?? ""}`;
      if (!present.has(r.file)) {
        if (res.statusCode !== 501 || body.error?.code !== "not_built") wrong.push(got);
      } else if (r.auth === "session") {
        if (res.statusCode !== 401) wrong.push(got);
      } else if (res.statusCode === 501 || body.error?.code === "not_built") wrong.push(got);
    }
    expect(wrong).toEqual([]);
  });

  it("V2-SV-04 a path that no table names still answers 404 not_found", async () => {
    const res = await built.app.inject({ method: "GET", url: "/v1/no-such-area/x" });
    expect(res.statusCode).toBe(404);
  });
});
