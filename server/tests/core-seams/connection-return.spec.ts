/**
 * core-seams-v3 round 4 (security-roles.md:552, connectionReturn "finishes the link"): GET
 * /v1/connections/return/{provider} hands { provider, code, state, realmId } to the handler a part registered for that
 * provider (svc-sync: quickbooks_online) and answers what it answers; a provider with no handler stays 404 not_found.
 * The real service with every route file; no database (the route is open).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.js";
import type { BuiltApp } from "../../src/app.js";
import { buildPorts } from "../../src/ports/build.js";
import { readEnv, registerConnectionReturn } from "../../src/ports/index.js";

const env = readEnv({ TRAMP_TODAY: "2026-11-17", TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no" });
let built: BuiltApp;
const got: Array<Record<string, unknown>> = [];
let off: () => void = () => undefined;
beforeAll(async () => {
  off = registerConnectionReturn("cs3_test_provider", async ({ provider, code, state, realmId }) => (got.push({ provider, code, state, realmId }), { linked: true }));
  built = await buildApp({ env, ports: buildPorts(env) });
}, 120_000);
afterAll(async () => {
  off();
  await built?.app.close();
});

describe("CS3-RETURN the connection return of a provider", () => {
  it("a registered provider's handler receives provider, code, state and realmId, and its answer is served", async () => {
    const r = await built.app.inject({ method: "GET", url: "/v1/connections/return/cs3_test_provider?code=c0de&state=st4te&realmId=9130357" });
    expect([r.statusCode, r.body], r.body.slice(0, 200)).toEqual([200, JSON.stringify({ linked: true })]);
    expect(got).toEqual([{ provider: "cs3_test_provider", code: "c0de", state: "st4te", realmId: "9130357" }]);
    await built.app.inject({ method: "GET", url: "/v1/connections/return/cs3_test_provider?code=c1&state=s1" });
    expect(got.at(-1), "absent fields are null").toEqual({ provider: "cs3_test_provider", code: "c1", state: "s1", realmId: null });
  });

  it("a provider with no handler stays 404 not_found, and a second handler for one provider is refused", async () => {
    const r = await built.app.inject({ method: "GET", url: "/v1/connections/return/nobody_registered?code=x&state=y" });
    expect([r.statusCode, (JSON.parse(r.body) as { error: { code: string } }).error.code]).toEqual([404, "not_found"]);
    expect(() => registerConnectionReturn("cs3_test_provider", async () => ({}))).toThrow(/already registered/);
  });
});
