/**
 * svc-security-sign-in, SEC-17 step-up before adding an authenticator app or a passkey: a
 * person with no app proves it with a fresh email code; a person with an app or a passkey uses it. The proof lasts 10
 * minutes and belongs to ONE session: a stolen session cannot add its own app or passkey. Each test is shown red
 * first, and each rule by a mutation; a seat that did not write these tests reads them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { totpAt } from "../../../src/areas/security-sign-in/totp.js";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { passkeyCalls } from "./passkey-calls.js";
import { dbTestsRun } from "./pg.js";
import { softPasskey } from "./soft-passkey.js";

const RP = { rpID: "tramp.test", origin: "http://tramp.test" };
let rig: Rig;
let marc = "";
let secret = "";
const addApp = (token: string, name: string) => rig.call("POST", "/v1/me/authenticators", { name }, token);
const stepUp = (token: string, body: Record<string, unknown>) => rig.call("POST", "/v1/auth/step-up", body, token);

describe.skipIf(!dbTestsRun())("security sign-in: step-up before adding an app or a passkey", () => {
  beforeAll(async () => {
    rig = await startRig("sso_step_up");
    marc = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" })) ?? "";
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("SEC-17 with no fresh proof, adding an app or a passkey is refused; a fresh email code (no app yet) lets this session add one", async () => {
    expect([(await addApp(marc, "Phone app")).status, (await rig.call("POST", "/v1/me/passkeys", {}, marc)).status]).toEqual([403, 403]);
    await stepUpByEmail(rig, marc, MARC);
    const added = await addApp(marc, "Phone app");
    expect(added.status, JSON.stringify(added.json)).toBe(201);
    secret = String(added.json["secret"]);
  });

  it("SEC-17 a proof older than 10 minutes is refused", async () => {
    rig.later(11);
    const late = await addApp(marc, "Tablet app");
    expect([late.status, late.code]).toEqual([403, "not_allowed"]);
  });

  it("SEC-17 a person with an app proves with it, never with the email code; a wrong app code proves nothing", async () => {
    const byMail = await stepUp(marc, { kind: "email_code" });
    expect([byMail.status, byMail.code]).toEqual([403, "not_allowed"]);
    const wrong = await stepUp(marc, { kind: "authenticator", code: totpAt(secret, rig.nowMs()) === "000000" ? "111111" : "000000" });
    expect([wrong.status, wrong.code]).toEqual([403, "not_allowed"]);
    expect((await addApp(marc, "Tablet app")).status).toBe(403);
  });

  it("SEC-17 the proof belongs to its session: Marc's other (stolen) session cannot add an app with it", async () => {
    const stolen = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-other-laptop" })) ?? "";
    expect(stolen.length).toBeGreaterThan(15);
    expect((await stepUp(marc, { kind: "authenticator", code: totpAt(secret, rig.nowMs()) })).status).toBe(200);
    const theirs = await addApp(stolen, "Attacker app");
    expect([theirs.status, theirs.code]).toEqual([403, "not_allowed"]);
    expect((await addApp(marc, "Tablet app")).status).toBe(201);
  });

  it("SEC-17 a passkey proves a step-up; an answer signed by another key does not", async () => {
    const key = softPasskey(RP);
    expect((await passkeyCalls(rig).register(marc, key, "MacBook Touch ID")).status).toBe(201);
    rig.later(11);
    const ask = async () => String(((await stepUp(marc, { kind: "passkey" })).json["options"] as { challenge?: string } | undefined)?.challenge ?? "");
    const forged = await stepUp(marc, { kind: "passkey", response: key.signIn(await ask(), { forge: true, counter: key.counter + 1 }) });
    expect([forged.status, forged.code]).toEqual([403, "not_allowed"]);
    expect((await addApp(marc, "Watch app")).status).toBe(403);
    const proved = await stepUp(marc, { kind: "passkey", response: key.signIn(await ask()) });
    expect(proved.status, JSON.stringify(proved.json)).toBe(200);
    expect((await addApp(marc, "Watch app")).status).toBe(201);
  });
});
