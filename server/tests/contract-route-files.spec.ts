import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { V2 } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp, listRouteFiles } from "../src/app.js";
import type { BuiltApp } from "../src/app.js";
import { buildPorts } from "../src/ports/build.js";
import { readEnv } from "../src/ports/env.js";
import { describedTags, routeFileProblems, textIn } from "./core-seams/route-files.js";
import { OpenApiDoc } from "./fixtures/contract/route-drift.js";

/**
 * The route files of server/src/routes/ against the two route tables (split out of contract.spec.ts). Version 1
 * files are exactly the version 1 table's; a version 2 file (`v2-<part>.ts`) is one of the v2 table's and serves
 * every route that table gives it.
 */
const ROUTES_DIR = fileURLToPath(new URL("../src/routes", import.meta.url));
const env = readEnv({ TRAMP_TODAY: "2026-11-17" });
let built: BuiltApp;
let doc: OpenApiDoc;

beforeAll(async () => {
  built = await buildApp({ env, ports: buildPorts(env) });
  const res = await built.app.inject({ method: "GET", url: "/openapi.json" });
  expect(res.statusCode).toBe(200);
  doc = OpenApiDoc.parse(res.json());
}, 60_000); // buildApp loads every route file: 14 s and more on a loaded machine
afterAll(async () => {
  await built?.app.close();
});

describe("route files = the route tables", () => {
  it("CT-002 the description tags every version 1 route file of server/src/routes/, and no other; version 2 files are the v2 table's", () => {
    expect(describedTags(doc)).toEqual(listRouteFiles(ROUTES_DIR).filter((f) => !f.startsWith("v2-")));
    expect(routeFileProblems(listRouteFiles(ROUTES_DIR), textIn(ROUTES_DIR), new Set(built.served))).toEqual([]);
  });

  it("CT-003 each route is served by the file the table names (version 1 and every landed version 2 file)", () => {
    expect(built.routeFiles).toEqual(listRouteFiles(ROUTES_DIR));
    expect(routeFileProblems(built.routeFiles, textIn(ROUTES_DIR), new Set(built.served))).toEqual([]);
  });
});

/**
 * CT-002 and CT-003 on a scratch copy of the routes folder holding a version 2 route file, as an area lane lands one:
 * green for a v2 file of the table that serves its routes; red for an unknown v2 file or one route left out.
 */
describe("CT-002/CT-003 with a version 2 route file landed (scratch copy of server/src/routes/)", () => {
  let scratch: string;
  const landed = V2.V2_ROUTE_FILES[0];
  const routeFile = (keys: string[]) => `import type { RouteRegistrar } from "../ports/index.js";\nexport default function routes(r: RouteRegistrar): void {\n${keys.map((k) => `  r.serve("${k}", async () => ({}));`).join("\n")}\n}\n`;
  const keysOf = V2.v2RoutesOfFile(landed).map((r) => V2.v2RouteKey(r));
  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), "tramp-routes-v2-"));
    // the version 1 files only: a landed area file imports its area by a path the scratch folder does not have
    cpSync(ROUTES_DIR, scratch, { recursive: true, filter: (src) => !basename(src).startsWith("v2-") });
  });
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  it("CT-014 a landed v2 file serving every route the v2 table gives it: CT-002 and CT-003 stay green", () => {
    writeFileSync(join(scratch, `${landed}.ts`), routeFile(keysOf));
    expect(listRouteFiles(scratch)).toContain(landed);
    expect(describedTags(doc)).toEqual(listRouteFiles(scratch).filter((f) => !f.startsWith("v2-")));
    expect(routeFileProblems(listRouteFiles(scratch), textIn(scratch))).toEqual([]);
  });

  it("CT-015 the check can fail: an unknown v2 file, and a landed file that leaves one route out", () => {
    writeFileSync(join(scratch, "v2-not-in-table.ts"), routeFile([]));
    writeFileSync(join(scratch, `${landed}.ts`), routeFile(keysOf.slice(1)));
    expect(keysOf.length).toBeGreaterThan(0);
    expect(routeFileProblems(listRouteFiles(scratch), textIn(scratch))).toEqual([
      `${landed}.ts must serve ${keysOf[0]}`,
      "v2-not-in-table.ts is not a route file of contracts/src/v2/routes.ts",
    ]);
  });
});
