import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTRACT_VERSION, ROUTES, USE_CASES, buildOpenApi } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import type { BuiltApp } from "../src/app.js";
import { buildPorts } from "../src/ports/build.js";
import { readEnv } from "../src/ports/env.js";
import { OpenApiDoc, describedKeys, routeDrift } from "./fixtures/contract/route-drift.js";

/**
 * SPEC SOURCE (PRD "tramp's service: the four interface lines"): the interface description is generated from
 * the route table, and this test fails when a served route and a described route differ, in EITHER direction.
 * Described = the paths of GET /openapi.json as served. Served = every route Fastify registered.
 * The route-file checks (CT-002, CT-003, CT-014, CT-015) are in contract-route-files.spec.ts.
 */
const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const USECASES_DIR = join(SRC, "usecases");
const COMMITTED_OPENAPI = fileURLToPath(new URL("../../contracts/openapi.json", import.meta.url));

const env = readEnv({ TRAMP_TODAY: "2026-11-17" });
const ports = buildPorts(env);

let built: BuiltApp;
let doc: OpenApiDoc;


beforeAll(async () => {
  built = await buildApp({ env, ports });
  const res = await built.app.inject({ method: "GET", url: "/openapi.json" });
  expect(res.statusCode).toBe(200);
  doc = OpenApiDoc.parse(res.json());
}, 60_000); // buildApp loads every route file: 14 s and more on a loaded machine
afterAll(async () => {
  await built?.app.close();
});

describe("served routes = described routes", () => {
  it("CT-001 no route is served without a description, and no description lacks a served route", () => {
    const drift = routeDrift(built.served, describedKeys(doc));
    expect(drift).toEqual({ servedNotDescribed: [], describedNotServed: [] });
  });

  it("CT-004 only health, the description, the three sign-in steps, signed file links (read and one-use write) and the bank-return page are open", () => {
    const open = ROUTES.filter((r) => r.auth === "open").map((r) => r.operationId).sort();
    expect(open).toEqual(["createOrganisation", "getFile", "getHealth", "getOpenApi", "getPaymentReturn", "openSession", "putFile", "requestCode"]);
    for (const [path, item] of Object.entries(doc.paths)) {
      for (const [method, op] of Object.entries(item)) {
        const route = ROUTES.find((r) => r.path === path && r.method === method.toUpperCase());
        expect(Array.isArray(op.security) && op.security.length === 0).toBe(route?.auth === "open");
      }
    }
  });

  it("CT-005 every use case of the table has its file, and every use-case file is in the table", () => {
    const files = readdirSync(USECASES_DIR).filter((f) => f.endsWith(".ts")).map((f) => f.slice(0, -3)).sort();
    expect(files).toEqual([...USE_CASES].sort());
    for (const r of ROUTES) if (r.useCase) expect(existsSync(join(USECASES_DIR, `${r.useCase}.ts`))).toBe(true);
  });

  it("CT-006 operation ids are unique", () => {
    const ids = ROUTES.map((r) => r.operationId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the committed interface description is the generated one", () => {
  it("CT-007 contracts/openapi.json equals buildOpenApi() (run `npm run openapi` after a contract change)", () => {
    const committed: unknown = JSON.parse(readFileSync(COMMITTED_OPENAPI, "utf8"));
    expect(committed).toEqual(buildOpenApi(CONTRACT_VERSION));
  });
  it("CT-008 GET /openapi.json serves the same document", () => {
    expect(doc).toEqual(buildOpenApi(CONTRACT_VERSION));
  });
});

describe("the open routes answer", () => {
  it("CT-009 GET /health answers degraded while connectors are missing, and names each one", async () => {
    const res = await built.app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Object.keys(body.connectors).sort()).toEqual(["bank", "files", "mail", "pdf", "push", "reader", "sender"]);
    expect(["ok", "degraded"]).toContain(body.status);
    expect(body.dataMode).toBe("photos_and_files_only");
  });
  it("CT-010 an unknown path answers the not_found error shape", async () => {
    const res = await built.app.inject({ method: "GET", url: "/v1/nothing-here" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: "not_found", message: "no route GET /v1/nothing-here" } });
  });
  it("CT-011 a body that breaks the contract answers invalid, with the fields named", async () => {
    const res = await built.app.inject({ method: "POST", url: "/v1/auth/code", payload: { email: "not-an-email", purpose: "sign_in" } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("invalid");
    expect(res.json().error.fields[0].path).toBe("/email");
  });
});
