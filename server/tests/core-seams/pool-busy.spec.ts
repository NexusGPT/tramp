/**
 * core-seams-v3 item 11 (svc-bills-pay's review, risk 4: five releases at once): when every connection of the pool
 * is taken, a call waits at most the pool's wait time and answers "busy" with a retry time, never hangs. The busy
 * answer is version 1's upstream_down (502) with retryAfterSeconds: the vocabulary has no `busy` code (question to
 * the lead in docs/lanes/core-seams-v3.md). The real service on a scratch database (needs TRAMP_DATABASE_URL).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.js";
import { openDatabase } from "../../src/core/index.js";
import type { CoreDatabase } from "../../src/core/index.js";
import { CAMILLE, RIG_TIMEOUT_MS, startRig } from "../high-risk/rig.js";
import type { Rig } from "../high-risk/rig.js";

let rig: Rig;
let token: string;
beforeAll(async () => {
  rig = await startRig({ name: "cs3-pool-busy", seed: true });
  token = (await rig.signIn(CAMILLE)).token;
}, RIG_TIMEOUT_MS);
afterAll(async () => rig?.close());

describe("CS3-POOL a full pool answers busy within its wait time", () => {
  it("with its one connection held, a call answers 502 upstream_down 'busy' with a retry time in under 2 s; once released it answers 200", async () => {
    const tiny = openDatabase(rig.env, () => undefined, { max: 1, waitMs: 300 }) as CoreDatabase;
    const { app } = await buildApp({ env: rig.env, ports: rig.ports, db: tiny });
    const held = await tiny.pool.connect();
    try {
      const started = Date.now();
      const res = await app.inject({ method: "GET", url: "/v1/me", headers: { authorization: `Bearer ${token}` } });
      const took = Date.now() - started;
      const body = JSON.parse(res.body) as { error?: { code: string; message: string; retryAfterSeconds?: number } };
      expect([res.statusCode, body.error?.code, body.error?.message], res.body).toEqual([502, "upstream_down", "the database is busy: try again in a moment"]);
      expect(body.error?.retryAfterSeconds, "a retry time").toBeGreaterThan(0);
      expect(took, "never hangs past the wait time").toBeLessThan(2000);
    } finally {
      held.release();
    }
    const ok = await app.inject({ method: "GET", url: "/v1/me", headers: { authorization: `Bearer ${token}` } });
    expect(ok.statusCode, ok.body.slice(0, 200)).toBe(200);
    await app.close();
  });
});
