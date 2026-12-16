/**
 * svc-security-sign-in, F5 through the real route: with no sign-in step registered (the service loaded WITHOUT
 * server/src/routes/v2-security-sign-in.ts, only version 1's auth routes), POST /v1/auth/session with a right email
 * code is refused and opens no session: the email code fails closed. Shown red by a mutation of open-session.ts.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { tokenOf } from "./flow.js";
import { CAMILLE, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { dbTestsRun } from "./pg.js";

const AUTH_ROUTES = fileURLToPath(new URL("../../../src/routes/auth.ts", import.meta.url));
let rig: Rig;
let routes = "";

describe.skipIf(!dbTestsRun())("security sign-in: the email code with no sign-in step", () => {
  beforeAll(async () => {
    routes = mkdtempSync(join(tmpdir(), "tramp-auth-only-"));
    writeFileSync(join(routes, "auth.ts"), `export { default } from ${JSON.stringify(AUTH_ROUTES)};\n`);
    rig = await startRig("sso_no_step", { routesDir: routes });
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
    if (routes) rmSync(routes, { recursive: true, force: true });
  });

  it("F5 a right email code opens no session when no sign-in step is registered", async () => {
    expect((await rig.call("POST", "/v1/auth/code", { email: CAMILLE, purpose: "sign_in" })).status).toBe(202);
    const code = (await rig.ports.sender.sent()).filter((m) => m.to === CAMILLE).at(-1)?.code ?? "";
    expect(code).toMatch(/^\d{6}$/);
    const opened = await rig.call("POST", "/v1/auth/session", { email: CAMILLE, code, deviceToken: "camille-laptop-1" });
    expect([opened.status, opened.code, tokenOf(opened)], JSON.stringify(opened.json)).toEqual([403, "not_allowed", null]);
    expect(((await rig.db.pool.query(`SELECT 1 FROM "session"`)).rowCount ?? 0), "no session row").toBe(0);
  });
});
