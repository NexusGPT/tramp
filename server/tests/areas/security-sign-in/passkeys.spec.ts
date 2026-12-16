/**
 * svc-security-sign-in, passkeys (SEC-09) on @simplewebauthn/server, on the real service (harness.ts) with a software
 * passkey (soft-passkey.ts). Each refusal names a rule: a challenge used once and expiring, the origin and RP id
 * checked, a signature by the registered key, a sign counter that grows, a credential of another person never
 * signing in, a public challenge never passing as an emailed code, a passkey only where the email code is allowed,
 * and the second-step rule after a passkey (a second step only on a risk signal, SEC-15). High-risk work (a sign-in):
 * each test is shown red by a mutation of its rule; a seat that did not write these tests reads them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { CAMILLE, MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { passkeyCalls } from "./passkey-calls.js";
import { softPasskey } from "./soft-passkey.js";
import type { SoftPasskey } from "./soft-passkey.js";
import { dbTestsRun } from "./pg.js";

const RP = { rpID: "tramp.test", origin: "http://tramp.test" };
let rig: Rig;
let marc = "";
let camille = "";
let marcKey: SoftPasskey;
let camilleKey: SoftPasskey;
let options: ReturnType<typeof passkeyCalls>["options"];
let verify: ReturnType<typeof passkeyCalls>["verify"];
let register: ReturnType<typeof passkeyCalls>["register"];
describe.skipIf(!dbTestsRun())("security sign-in: passkeys", () => {
  beforeAll(async () => {
    rig = await startRig("sso_passkey");
    ({ options, verify, register } = passkeyCalls(rig));
    marc = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" })) ?? "";
    camille = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: CAMILLE, deviceToken: "camille-computer-1" })) ?? "";
    await stepUpByEmail(rig, marc, MARC);
    await stepUpByEmail(rig, camille, CAMILLE);
    marcKey = softPasskey(RP);
    camilleKey = softPasskey(RP);
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("SEC-09 Marc registers a passkey, then signs in with it", async () => {
    const added = await register(marc, marcKey, "MacBook Touch ID");
    expect([added.status, String(added.json["id"]).startsWith("pky_")], JSON.stringify(added.json)).toEqual([201, true]);
    const o = await options(MARC);
    const answer = await verify(o.pendingToken, marcKey.signIn(o.challenge));
    expect([answer.status, tokenOf(answer) === null], JSON.stringify(answer.json)).toEqual([200, false]);
  });

  it("SEC-09 a challenge is used once: the same answer again, or a fresh answer to it, opens nothing", async () => {
    const o = await options(MARC);
    const response = marcKey.signIn(o.challenge);
    expect((await verify(o.pendingToken, response)).status).toBe(200);
    const again = await verify(o.pendingToken, response);
    expect([again.status, again.code, tokenOf(again)]).toEqual([403, "not_allowed", null]);
    const fresh = await verify(o.pendingToken, marcKey.signIn(o.challenge));
    expect([fresh.status, fresh.code, tokenOf(fresh)]).toEqual([403, "not_allowed", null]);
  });

  it("SEC-09 a challenge answered after 5 minutes opens nothing", async () => {
    const o = await options(MARC);
    rig.later(6);
    const late = await verify(o.pendingToken, marcKey.signIn(o.challenge));
    expect([late.status, late.code, tokenOf(late)]).toEqual([403, "not_allowed", null]);
  });

  it("SEC-09 an answer made for another origin or another RP id opens nothing", async () => {
    const o1 = await options(MARC);
    const origin = await verify(o1.pendingToken, marcKey.signIn(o1.challenge, { origin: "http://evil.example" }));
    expect([origin.status, origin.code]).toEqual([403, "not_allowed"]);
    const o2 = await options(MARC);
    const rp = await verify(o2.pendingToken, marcKey.signIn(o2.challenge, { rpID: "evil.example" }));
    expect([rp.status, rp.code]).toEqual([403, "not_allowed"]);
  });

  it("SEC-09 an answer signed by another key (a forged assertion) opens nothing", async () => {
    const o = await options(MARC);
    const forged = await verify(o.pendingToken, marcKey.signIn(o.challenge, { forge: true, counter: marcKey.counter + 1 }));
    expect([forged.status, forged.code, tokenOf(forged)]).toEqual([403, "not_allowed", null]);
  });

  it("SEC-09 a sign counter that does not grow (a copied key) opens nothing", async () => {
    // the count tramp holds (the key itself counted the refused answers above too, as a real one does)
    const held = Number((await rig.db.pool.query<{ counter: string }>(`SELECT counter FROM passkey WHERE credential_id = $1`, [marcKey.credentialId])).rows[0]?.counter);
    expect(held).toBeGreaterThan(0);
    const o = await options(MARC);
    const stale = await verify(o.pendingToken, marcKey.signIn(o.challenge, { counter: held }));
    expect([stale.status, stale.code, tokenOf(stale)]).toEqual([403, "not_allowed", null]);
  });

  it("SEC-09 Marc's passkey never signs Camille in", async () => {
    expect((await register(camille, camilleKey, "Camille's phone")).status).toBe(201);
    const o = await options(CAMILLE);
    const stolen = await verify(o.pendingToken, marcKey.signIn(o.challenge));
    expect([stolen.status, stolen.code, tokenOf(stolen)]).toEqual([403, "not_allowed", null]);
  });

  it("SEC-15 the public passkey challenge never passes as an emailed second-step code", async () => {
    const o = await options(MARC);
    expect(o.held, "tramp holds this token's sign-in: a real one").toBe(true);
    const asCode = await rig.call("POST", "/v1/auth/second-step", { pendingToken: o.pendingToken, kind: "email_code", code: o.challenge });
    expect([asCode.status, asCode.code, tokenOf(asCode)]).toEqual([403, "not_allowed", null]);
  });

  it("SEC-15 after refused tries (a risk signal), a passkey sign-in asks a second step and opens nothing yet", async () => {
    const o = await options(MARC);
    const answer = await verify(o.pendingToken, marcKey.signIn(o.challenge));
    expect([answer.status, answer.json["secondStep"], tokenOf(answer)], JSON.stringify(answer.json)).toEqual([200, ["email_code"], null]);
  });

  it("SEC-09 a person whose role leaves out the email code gets no passkey option and cannot finish one", async () => {
    const before = await options(CAMILLE);
    expect(before.held).toBe(true);
    const saved = await rig.call("PUT", "/v1/security/settings", { methodsByRole: { member: ["microsoft"] } }, marc);
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect((await options(CAMILLE)).held, "no sign-in is held for her any more").toBe(false);
    const late = await verify(before.pendingToken, camilleKey.signIn(before.challenge));
    expect([late.status, late.code, tokenOf(late)]).toEqual([403, "not_allowed", null]);
  });
});
