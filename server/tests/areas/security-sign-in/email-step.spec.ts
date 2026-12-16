/**
 * svc-security-sign-in, the second step after the EMAIL CODE (SEC-16, SEC-18): POST /v1/auth/session asks the
 * registered sign-in step, which answers a second step with its pendingToken on an untrusted device when the person
 * has an authenticator app. High-risk work (a sign-in): written first and seen failing.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { totpAt } from "../../../src/areas/security-sign-in/totp.js";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { CAMILLE, MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { dbTestsRun } from "./pg.js";

let rig: Rig;
let marc = "";
let secret = "";
const codeSignIn = async (email: string, deviceToken: string) => {
  await rig.call("POST", "/v1/auth/code", { email, purpose: "sign_in" });
  const code = (await rig.ports.sender.sent()).filter((m) => m.to === email).at(-1)?.code ?? "";
  return rig.call("POST", "/v1/auth/session", { email, code, deviceToken });
};

describe.skipIf(!dbTestsRun())("security sign-in: the second step after the email code", () => {
  beforeAll(async () => {
    rig = await startRig("sso_email");
    marc = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" })) ?? "";
    await stepUpByEmail(rig, marc, MARC);
    secret = String((await rig.call("POST", "/v1/me/authenticators", { name: "iPhone 1Password" }, marc)).json["secret"]);
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("SEC-16 the email code on an untrusted device answers a second step and opens no session; the app's code opens it", async () => {
    const first = await codeSignIn(MARC, "marc-laptop-9");
    expect([first.status, tokenOf(first)], JSON.stringify(first.json)).toEqual([200, null]);
    expect(first.json["secondStep"]).toEqual(["authenticator"]);
    const done = await rig.call("POST", "/v1/auth/second-step", { pendingToken: first.json["pendingToken"], kind: "authenticator", code: totpAt(secret, rig.nowMs()), trustDevice: true });
    expect([done.status, tokenOf(done) === null], JSON.stringify(done.json)).toEqual([200, false]);
  });

  it("SEC-16 the email code on the device trusted a moment ago opens the session directly", async () => {
    rig.later(1);
    const again = await codeSignIn(MARC, "marc-laptop-9");
    expect([again.status, tokenOf(again) === null], JSON.stringify(again.json)).toEqual([200, false]);
  });

  it("F6 an email-code sign-in records the request's IP, browser, country and network like the other methods", async () => {
    rig.later(1);
    await rig.call("POST", "/v1/auth/code", { email: CAMILLE, purpose: "sign_in" });
    const code = (await rig.ports.sender.sent()).filter((m) => m.to === CAMILLE).at(-1)?.code ?? "";
    const ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
    const opened = await rig.call("POST", "/v1/auth/session", { email: CAMILLE, code, deviceToken: "camille-laptop-f6" }, undefined, { "user-agent": ua, "x-tramp-country": "be", "x-tramp-network": "Prolinea" });
    expect([opened.status, tokenOf(opened) === null], JSON.stringify(opened.json)).toEqual([200, false]);
    const row = await rig.db.pool.query<{ ip: string; device: string; place: string | null; network: string | null }>(
      `SELECT ip, device, place, network FROM sign_in WHERE person_id = 'per_ssocamille' AND result = 'ok' ORDER BY at DESC LIMIT 1`,
    );
    expect(row.rows[0]).toEqual({ ip: "127.0.0.1", device: "Chrome on Mac", place: "BE", network: "Prolinea" });
  });

  it("SEC-16 a person with no authenticator app signs in on the email code alone (a second email code proves nothing new)", async () => {
    const camille = await codeSignIn(CAMILLE, "camille-laptop-1");
    expect([camille.status, tokenOf(camille) === null], JSON.stringify(camille.json)).toEqual([200, false]);
  });

  it("SEC-18 with strict two-step on, a person with no app sees 'set up an authenticator to continue'", async () => {
    expect((await rig.call("PUT", "/v1/security/settings", { strictTwoStep: true }, marc)).status).toBe(200);
    const camille = await codeSignIn(CAMILLE, "camille-laptop-2");
    expect([camille.status, camille.code, camille.message]).toEqual([403, "not_allowed", "set up an authenticator to continue"]);
    expect((await rig.call("PUT", "/v1/security/settings", { strictTwoStep: false }, marc)).status).toBe(200);
  });
});
