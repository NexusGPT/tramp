/**
 * svc-security-sign-in, adding and removing a passkey (SEC-09) on @simplewebauthn/server, on the real service with a
 * software passkey. A registration answer is checked against the challenge tramp issued to THIS person, from tramp's
 * own origin; a refused answer stores nothing. A passkey is removed only by its owner. Each test is shown red by a
 * mutation of its rule.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { CAMILLE, MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { passkeyCalls } from "./passkey-calls.js";
import { softPasskey } from "./soft-passkey.js";
import { dbTestsRun } from "./pg.js";

const RP = { rpID: "tramp.test", origin: "http://tramp.test" };
let rig: Rig;
let marc = "";
let camille = "";
const challengeOf = (options: unknown): string => (typeof options === "object" && options !== null && "challenge" in options ? String(options.challenge) : "");
const start = async (token: string) => {
  const s = await rig.call("POST", "/v1/me/passkeys", {}, token);
  return { registrationToken: s.json["registrationToken"], challenge: challengeOf(s.json["options"]) };
};
const stored = async () => Number((await rig.db.pool.query<{ n: string }>(`SELECT count(*) AS n FROM passkey`)).rows[0]?.n);

describe.skipIf(!dbTestsRun())("security sign-in: passkey registration", () => {
  beforeAll(async () => {
    rig = await startRig("sso_pkreg");
    marc = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" })) ?? "";
    camille = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: CAMILLE, deviceToken: "camille-computer-1" })) ?? "";
    await stepUpByEmail(rig, marc, MARC);
    await stepUpByEmail(rig, camille, CAMILLE);
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("SEC-09 a registration answer to another challenge, or from another origin, stores nothing", async () => {
    const s1 = await start(marc);
    const wrongChallenge = await rig.call("POST", "/v1/me/passkeys", { registrationToken: s1.registrationToken, response: softPasskey(RP).register("bm90LXRoaXMtY2hhbGxlbmdl"), name: "Laptop" }, marc);
    expect([wrongChallenge.status, wrongChallenge.code]).toEqual([400, "invalid"]);
    const s2 = await start(marc);
    const evil = softPasskey({ rpID: RP.rpID, origin: "http://evil.example" });
    const wrongOrigin = await rig.call("POST", "/v1/me/passkeys", { registrationToken: s2.registrationToken, response: evil.register(s2.challenge), name: "Laptop" }, marc);
    expect([wrongOrigin.status, wrongOrigin.code]).toEqual([400, "invalid"]);
    expect(await stored()).toBe(0);
  });

  it("SEC-09 Marc's registration token adds nothing for Camille", async () => {
    const s = await start(marc);
    const taken = await rig.call("POST", "/v1/me/passkeys", { registrationToken: s.registrationToken, response: softPasskey(RP).register(s.challenge), name: "Phone" }, camille);
    expect([taken.status, taken.code]).toEqual([404, "not_found"]);
    expect(await stored()).toBe(0);
  });

  it("SEC-09 a passkey is removed only by its owner", async () => {
    const added = await passkeyCalls(rig).register(marc, softPasskey(RP), "MacBook Touch ID");
    expect(added.status, JSON.stringify(added.json)).toBe(201);
    const id = String(added.json["id"]);
    expect((await rig.call("DELETE", `/v1/me/passkeys/${id}`, undefined, camille)).status).toBe(404);
    expect(await stored()).toBe(1);
    expect((await rig.call("DELETE", `/v1/me/passkeys/${id}`, undefined, marc)).status).toBe(200);
    expect(await stored()).toBe(0);
  });

  it("N7 a registration made for another RP id stores nothing; a registration token is used once and lasts 5 minutes", async () => {
    const before = await stored();
    const s1 = await start(marc);
    const otherRp = softPasskey({ rpID: "evil.example", origin: RP.origin });
    const wrongRp = await rig.call("POST", "/v1/me/passkeys", { registrationToken: s1.registrationToken, response: otherRp.register(s1.challenge), name: "Laptop" }, marc);
    expect([wrongRp.status, wrongRp.code]).toEqual([400, "invalid"]);
    const s2 = await start(marc);
    const once = softPasskey(RP);
    expect((await rig.call("POST", "/v1/me/passkeys", { registrationToken: s2.registrationToken, response: once.register(s2.challenge), name: "Laptop" }, marc)).status).toBe(201);
    const reused = await rig.call("POST", "/v1/me/passkeys", { registrationToken: s2.registrationToken, response: softPasskey(RP).register(s2.challenge), name: "Laptop 2" }, marc);
    expect([reused.status, reused.code]).toEqual([404, "not_found"]);
    const s3 = await start(marc);
    rig.later(6);
    const late = await rig.call("POST", "/v1/me/passkeys", { registrationToken: s3.registrationToken, response: softPasskey(RP).register(s3.challenge), name: "Laptop 3" }, marc);
    expect([late.status, late.code]).toEqual([400, "invalid"]);
    expect(await stored()).toBe(before + 1);
  });
});
