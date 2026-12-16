import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTRACT_VERSION, buildOpenApi } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { buildPorts } from "../src/ports/build.js";
import { readEnv } from "../src/ports/env.js";
import { OpenApiDoc, describedKeys, routeDrift } from "./fixtures/contract/route-drift.js";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const ROUTES_DIR = join(SRC, "routes");
const env = readEnv({ TRAMP_TODAY: "2026-11-17" });
const ports = buildPorts(env);
const doc = OpenApiDoc.parse(buildOpenApi(CONTRACT_VERSION));

/**
 * The checker is proven on a scratch copy of the routes folder: a route file that serves an undescribed
 * route, and a missing file, each turn the comparison red. A checker that never fails tests nothing.
 */
describe("the drift check goes red on a real drift", () => {
  let scratch: string;
  beforeAll(() => {
    // inside server/ so that "@tramp/contracts" still resolves; removed after the test
    scratch = mkdtempSync(join(SRC, "..", ".contract-scratch-"));
    cpSync(ROUTES_DIR, scratch, { recursive: true });
    for (const f of readdirSync(scratch)) {
      const p = join(scratch, f);
      writeFileSync(p, readFileSync(p, "utf8").replaceAll('from "../', `from "${SRC}`));
    }
  });
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  it("CT-012 served but not described: an extra route in a route file", async () => {
    const file = join(scratch, "devices.ts");
    writeFileSync(
      file,
      // Its own import: the built devices.ts (wave 3) no longer imports notBuilt.
      `import { notBuilt as ctNotBuilt } from "${SRC}ports/index.js";\n` +
        readFileSync(file, "utf8").replace(
          "export default function routes(r: RouteRegistrar): void {",
          'export default function routes(r: RouteRegistrar): void {\n  r.serve("GET /v1/devices/secret", ctNotBuilt("secret"));',
        ),
    );
    const copy = await buildApp({ env, ports, routesDir: scratch });
    const drift = routeDrift(copy.served, describedKeys(doc));
    await copy.app.close();
    expect(drift.servedNotDescribed).toEqual(["GET /v1/devices/secret"]);
  });

  it("CT-013 described but not served: a route file removed", async () => {
    rmSync(join(scratch, "export.ts"));
    rmSync(join(scratch, "devices.ts"));
    const copy = await buildApp({ env, ports, routesDir: scratch });
    const drift = routeDrift(copy.served, describedKeys(doc));
    await copy.app.close();
    expect(drift.describedNotServed.sort()).toEqual(["GET /v1/entities/{entityId}/exports/{month}", "PUT /v1/devices"]);
  });
});
