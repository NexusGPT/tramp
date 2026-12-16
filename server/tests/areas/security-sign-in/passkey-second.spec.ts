/**
 * svc-security-sign-in, a passkey as the SECOND step (SEC-18: it counts under strict
 * two-step), on the real service: after the email code, a person whose only second factor is a passkey is offered it
 * (strict included) and it opens the session; a forged answer, a used challenge or another person's passkey opens
 * nothing. Each test is shown red first and each rule by a mutation; a seat that did not write these tests reads them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { CAMILLE, MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { passkeyCalls } from "./passkey-calls.js";
import { dbTestsRun } from "./pg.js";
import { softPasskey } from "./soft-passkey.js";
import type { SoftPasskey } from "./soft-passkey.js";

const RP = { rpID: "tramp.test", origin: "http://tramp.test" };
let rig: Rig;
let marcKey: SoftPasskey;
let camilleKey: SoftPasskey;
const codeSignIn = async (email: string, deviceToken: string) => {
  await rig.call("POST", "/v1/auth/code", { email, purpose: "sign_in" });
  const code = (await rig.ports.sender.sent()).filter((m) => m.to === email).at(-1)?.code ?? "";
  return rig.call("POST", "/v1/auth/session", { email, code, deviceToken });
};
const challengeFor = async (pendingToken: string) => {
  const o = await rig.call("POST", "/v1/auth/passkey/options", { pendingToken });
  const opts = o.json["options"];
  return typeof opts === "object" && opts !== null && "challenge" in opts ? String(opts.challenge) : "";
};
const verify = (pendingToken: string, response: unknown) => rig.call("POST", "/v1/auth/passkey/verify", { pendingToken, response });

describe.skipIf(!dbTestsRun())("security sign-in: a passkey as the second step", () => {
  beforeAll(async () => {
    rig = await startRig("sso_passkey_second");
    const marc = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" })) ?? "";
    const camille = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: CAMILLE, deviceToken: "camille-computer-1" })) ?? "";
    await stepUpByEmail(rig, marc, MARC);
    await stepUpByEmail(rig, camille, CAMILLE);
    marcKey = softPasskey(RP);
    camilleKey = softPasskey(RP);
    expect((await passkeyCalls(rig).register(marc, marcKey, "MacBook Touch ID")).status).toBe(201);
    expect((await passkeyCalls(rig).register(camille, camilleKey, "Camille's phone")).status).toBe(201);
    expect((await rig.call("PUT", "/v1/security/settings", { strictTwoStep: true }, marc)).status).toBe(200);
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("SEC-18 under strict two-step, the email code then Marc's passkey opens the session; the row names the passkey", async () => {
    const first = await codeSignIn(MARC, "marc-laptop-p2");
    expect([first.status, first.json["secondStep"], tokenOf(first)], JSON.stringify(first.json)).toEqual([200, ["passkey"], null]);
    const pendingToken = String(first.json["pendingToken"]);
    const opened = await verify(pendingToken, marcKey.signIn(await challengeFor(pendingToken)));
    expect([opened.status, tokenOf(opened) === null], JSON.stringify(opened.json)).toEqual([200, false]);
    const row = await rig.db.pool.query<{ second_step: string }>(`SELECT second_step FROM sign_in WHERE person_id = 'per_ssomarc001' AND result = 'ok' AND method = 'email_code'`);
    expect(row.rows.map((r) => r.second_step)).toEqual(["passkey"]);
  });

  it("SEC-18 a forged answer, a used challenge, or Camille's passkey on Marc's sign-in opens nothing", async () => {
    const first = await codeSignIn(MARC, "marc-laptop-p3");
    const pendingToken = String(first.json["pendingToken"]);
    expect(pendingToken.length).toBeGreaterThan(15);
    const c1 = await challengeFor(pendingToken);
    const forged = await verify(pendingToken, marcKey.signIn(c1, { forge: true, counter: marcKey.counter + 1 }));
    expect([forged.status, forged.code, tokenOf(forged)]).toEqual([403, "not_allowed", null]);
    const reused = await verify(pendingToken, marcKey.signIn(c1));
    expect([reused.status, reused.code, tokenOf(reused)]).toEqual([403, "not_allowed", null]);
    const hers = await verify(pendingToken, camilleKey.signIn(await challengeFor(pendingToken)));
    expect([hers.status, hers.code, tokenOf(hers)]).toEqual([403, "not_allowed", null]);
    const right = await verify(pendingToken, marcKey.signIn(await challengeFor(pendingToken)));
    expect([right.status, tokenOf(right) === null], JSON.stringify(right.json)).toEqual([200, false]);
  });
});
