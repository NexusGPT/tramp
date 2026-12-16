/**
 * svc-security-sign-in, confirming a new authenticator app (SEC-14, schema round 3's confirmAuthenticator), on the real
 * service: the first code the app shows is checked against THAT app's sealed secret, and only the person's own app
 * can be confirmed. Shown red by a mutation of each rule.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { totpAt } from "../../../src/areas/security-sign-in/totp.js";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { CAMILLE, MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { dbTestsRun } from "./pg.js";

let rig: Rig;
let marc = "";
let camille = "";

describe.skipIf(!dbTestsRun())("security sign-in: confirming an authenticator app", () => {
  beforeAll(async () => {
    rig = await startRig("sso_confirm");
    marc = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" })) ?? "";
    camille = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: CAMILLE, deviceToken: "camille-computer-1" })) ?? "";
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("SEC-14 a code from another secret is invalid; the app's own code confirms it; Camille cannot confirm Marc's app", async () => {
    await stepUpByEmail(rig, marc, MARC);
    const added = await rig.call("POST", "/v1/me/authenticators", { name: "Phone app" }, marc);
    expect(added.status, JSON.stringify(added.json)).toBe(201);
    const id = String(added.json["id"]);
    const secret = String(added.json["secret"]);
    const wrong = await rig.call("POST", "/v1/me/authenticators/confirm", { id, code: totpAt("JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", rig.nowMs()) }, marc);
    expect([wrong.status, wrong.code]).toEqual([400, "invalid"]);
    const notHers = await rig.call("POST", "/v1/me/authenticators/confirm", { id, code: totpAt(secret, rig.nowMs()) }, camille);
    expect(notHers.status).toBe(404);
    const untouched = await rig.db.pool.query<{ last_used_at: Date | null }>(`SELECT last_used_at FROM authenticator WHERE id = $1`, [id]);
    expect(untouched.rows[0]?.last_used_at, "Camille's try leaves Marc's app unused").toBeNull();
    const right = await rig.call("POST", "/v1/me/authenticators/confirm", { id, code: totpAt(secret, rig.nowMs()) }, marc);
    expect([right.status, right.json["id"], right.json["lastUsedAt"] === null], JSON.stringify(right.json)).toEqual([200, id, false]);
  });
});
