/**
 * svc-security-sign-in, SEC-17 step-up through the real routes (second read, part 7): an 11-minute-old proof gets 403
 * on adding an app and on BOTH passkey calls, and nothing is stored; a fresh proof lets them through; renaming or
 * removing an app and removing a passkey need it too; wrong step-up codes count in the person's lock (H11). Each test
 * is shown red by a mutation of its rule; a seat that did not write these tests reads them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { totpAt } from "../../../src/areas/security-sign-in/totp.js";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { dbTestsRun } from "./pg.js";
import { softPasskey } from "./soft-passkey.js";

const RP = { rpID: "tramp.test", origin: "http://tramp.test" };
let rig: Rig;
let marc = "";
let secret = "";
let appId = "";
const count = async (table: "authenticator" | "passkey") => Number((await rig.db.pool.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`)).rows[0]?.n);
const challengeOf = (o: unknown): string => (typeof o === "object" && o !== null && "challenge" in o ? String(o.challenge) : "");
const byApp = () => rig.call("POST", "/v1/auth/step-up", { kind: "authenticator", code: totpAt(secret, rig.nowMs()) }, marc);

describe.skipIf(!dbTestsRun())("security sign-in: step-up through the routes", () => {
  beforeAll(async () => {
    rig = await startRig("sso_step_up_guard");
    marc = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" })) ?? "";
    await stepUpByEmail(rig, marc, MARC);
    const added = await rig.call("POST", "/v1/me/authenticators", { name: "Phone app" }, marc);
    expect(added.status).toBe(201);
    secret = String(added.json["secret"]);
    appId = String(added.json["id"]);
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("SEC-17 an 11-minute-old proof gets 403 on adding an app and on both passkey calls, and stores nothing", async () => {
    const start = await rig.call("POST", "/v1/me/passkeys", {}, marc);
    expect(start.status).toBe(201);
    rig.later(11);
    const [apps, keys] = [await count("authenticator"), await count("passkey")];
    expect((await rig.call("POST", "/v1/me/authenticators", { name: "Tablet app" }, marc)).status).toBe(403);
    expect((await rig.call("POST", "/v1/me/passkeys", {}, marc)).status).toBe(403);
    const finish = await rig.call("POST", "/v1/me/passkeys", { registrationToken: start.json["registrationToken"], response: softPasskey(RP).register(challengeOf(start.json["options"])), name: "Laptop" }, marc);
    expect([finish.status, finish.code]).toEqual([403, "not_allowed"]);
    expect([await count("authenticator"), await count("passkey")]).toEqual([apps, keys]);
    expect((await byApp()).status).toBe(200);
    const tablet = await rig.call("POST", "/v1/me/authenticators", { name: "Tablet app" }, marc);
    expect(tablet.status).toBe(201);
    secret = String(tablet.json["secret"]); // the phone app is removed below; the tablet stays
  });

  it("SEC-17 renaming or removing an app and removing a passkey need a fresh proof", async () => {
    const key = softPasskey(RP);
    const s = await rig.call("POST", "/v1/me/passkeys", {}, marc);
    const added = await rig.call("POST", "/v1/me/passkeys", { registrationToken: s.json["registrationToken"], response: key.register(challengeOf(s.json["options"])), name: "Laptop" }, marc);
    expect(added.status).toBe(201);
    rig.later(11);
    const refused = [
      await rig.call("PATCH", `/v1/me/authenticators/${appId}`, { name: "Old phone" }, marc),
      await rig.call("DELETE", `/v1/me/authenticators/${appId}`, undefined, marc),
      await rig.call("DELETE", `/v1/me/passkeys/${String(added.json["id"])}`, undefined, marc),
    ];
    expect(refused.map((r) => r.status)).toEqual([403, 403, 403]);
    expect([await count("authenticator"), await count("passkey")]).toEqual([2, 1]);
    expect((await byApp()).status).toBe(200);
    expect((await rig.call("PATCH", `/v1/me/authenticators/${appId}`, { name: "Old phone" }, marc)).status).toBe(200);
    expect((await rig.call("DELETE", `/v1/me/passkeys/${String(added.json["id"])}`, undefined, marc)).status).toBe(200);
    expect((await rig.call("DELETE", `/v1/me/authenticators/${appId}`, undefined, marc)).status).toBe(200);
  });

  it("H11 wrong step-up codes lock Marc: the fifth answers 900 seconds, and the right code is refused until then", async () => {
    rig.later(11);
    const wrong = totpAt(secret, rig.nowMs()) === "000000" ? "111111" : "000000";
    for (let i = 1; i <= 4; i++) expect((await rig.call("POST", "/v1/auth/step-up", { kind: "authenticator", code: wrong }, marc)).message).toBe("wrong code");
    const fifth = await rig.call("POST", "/v1/auth/step-up", { kind: "authenticator", code: wrong }, marc);
    expect([fifth.status, fifth.message, (fifth.json["error"] as { retryAfterSeconds?: number }).retryAfterSeconds]).toEqual([403, "too many wrong codes", 900]);
    expect((await byApp()).status).toBe(403);
    expect((await rig.call("POST", "/v1/me/authenticators", { name: "Watch app" }, marc)).status).toBe(403);
  });
});
