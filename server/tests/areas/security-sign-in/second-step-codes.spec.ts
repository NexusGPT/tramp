/**
 * svc-security-sign-in, the codes of the second step on the real service (harness.ts): H11 locks the PERSON (tries 1
 * to 4 answer "wrong code", the fifth locks for 15 minutes across new sign-ins), the emailed code never counts after
 * an email-code first step (F1), and a pendingToken opens nothing once used, once expired, or for another person.
 * High-risk work (a sign-in): each test is shown red by a mutation of its rule; a seat that did not write these tests
 * reads them before the part counts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { totpAt } from "../../../src/areas/security-sign-in/totp.js";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { CAMILLE, MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { dbTestsRun } from "./pg.js";

let rig: Rig;
let marcSecret = "";
const retryOf = (a: { json: Record<string, unknown> }): number | undefined => {
  const e = a.json["error"];
  return typeof e === "object" && e !== null && "retryAfterSeconds" in e && typeof e.retryAfterSeconds === "number" ? e.retryAfterSeconds : undefined;
};
/** The email code first step; with an app, it answers a second step and its pendingToken (checked: never empty). */
const codeSignIn = async (email: string, deviceToken: string) => {
  await rig.call("POST", "/v1/auth/code", { email, purpose: "sign_in" });
  const code = (await rig.ports.sender.sent()).filter((m) => m.to === email).at(-1)?.code ?? "";
  const first = await rig.call("POST", "/v1/auth/session", { email, code, deviceToken });
  expect([first.status, first.json["secondStep"]], `the first step of ${email}: ${JSON.stringify(first.json)}`).toEqual([200, ["authenticator"]]);
  return String(first.json["pendingToken"] ?? "");
};
const appCode = (pendingToken: string, code: string) => rig.call("POST", "/v1/auth/second-step", { pendingToken, kind: "authenticator", code });
const wrongFor = (secret: string) => (totpAt(secret, rig.nowMs()) === "000000" ? "111111" : "000000");

describe.skipIf(!dbTestsRun())("security sign-in: second-step codes", () => {
  beforeAll(async () => {
    rig = await startRig("sso_codes");
    const marc = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" })) ?? "";
    await stepUpByEmail(rig, marc, MARC);
    marcSecret = String((await rig.call("POST", "/v1/me/authenticators", { name: "Marc's app" }, marc)).json["secret"]);
    const camille = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: CAMILLE, deviceToken: "camille-computer-1" })) ?? "";
    await stepUpByEmail(rig, camille, CAMILLE);
    expect((await rig.call("POST", "/v1/me/authenticators", { name: "Camille's app" }, camille)).status).toBe(201);
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("H11 tries 1 to 4 answer 'wrong code'; the fifth locks Marc for 15 minutes, across new sign-ins, the right code included", async () => {
    const p1 = await codeSignIn(MARC, "marc-guess-1");
    for (let i = 1; i <= 4; i++) {
      const t = await appCode(p1, wrongFor(marcSecret));
      expect([i, t.status, t.code, t.message, retryOf(t)]).toEqual([i, 403, "not_allowed", "wrong code", undefined]);
    }
    const fifth = await appCode(p1, wrongFor(marcSecret));
    expect([fifth.status, fifth.message, retryOf(fifth)]).toEqual([403, "too many wrong codes", 900]);
    expect(retryOf(await appCode(p1, totpAt(marcSecret, rig.nowMs())))).toBe(900);
    const p2 = await codeSignIn(MARC, "marc-guess-2");
    const fresh = await appCode(p2, totpAt(marcSecret, rig.nowMs()));
    expect([fresh.status, tokenOf(fresh), retryOf(fresh)]).toEqual([403, null, 900]);
    rig.later(14);
    const p3 = await codeSignIn(MARC, "marc-guess-3");
    const still = await appCode(p3, totpAt(marcSecret, rig.nowMs()));
    expect([still.status, tokenOf(still), retryOf(still)]).toEqual([403, null, 60]);
    rig.later(2);
    const p4 = await codeSignIn(MARC, "marc-guess-4");
    const open = await appCode(p4, totpAt(marcSecret, rig.nowMs()));
    expect([open.status, tokenOf(open) === null], JSON.stringify(open.json)).toEqual([200, false]);
  });

  it("F1 after an email-code first step, no second email code is sent, and an emailed code never opens the session", async () => {
    rig.later(20);
    const p = await codeSignIn(MARC, "marc-laptop-f1");
    const send = await rig.call("POST", "/v1/auth/second-step/email", { pendingToken: p });
    expect([send.status, send.code]).toEqual([403, "not_allowed"]);
    const latest = (await rig.ports.sender.sent()).filter((m) => m.to === MARC).at(-1)?.code ?? "";
    const asCode = await rig.call("POST", "/v1/auth/second-step", { pendingToken: p, kind: "email_code", code: latest });
    expect([asCode.status, asCode.code, tokenOf(asCode)]).toEqual([403, "not_allowed", null]);
  });

  it("a pendingToken opens nothing once used, once past its 10 minutes, or with another person's app code", async () => {
    rig.later(20);
    const used = await codeSignIn(MARC, "marc-reuse");
    expect((await appCode(used, totpAt(marcSecret, rig.nowMs()))).status).toBe(200);
    const again = await appCode(used, totpAt(marcSecret, rig.nowMs()));
    expect([again.status, again.code, tokenOf(again)]).toEqual([403, "not_allowed", null]);
    const late = await codeSignIn(MARC, "marc-late");
    rig.later(11);
    const expired = await appCode(late, totpAt(marcSecret, rig.nowMs()));
    expect([expired.status, expired.code, tokenOf(expired)]).toEqual([403, "not_allowed", null]);
    const hers = await codeSignIn(CAMILLE, "camille-laptop-1");
    const marcsCode = await appCode(hers, totpAt(marcSecret, rig.nowMs()));
    expect([marcsCode.status, marcsCode.code, tokenOf(marcsCode)]).toEqual([403, "not_allowed", null]);
  });

  it("H11 eight wrong guesses sent at once: five are checked (four 'wrong code', the fifth locks), three are refused unchecked", async () => {
    rig.later(20);
    const p = await codeSignIn(MARC, "marc-laptop-race");
    const answers = await Promise.all(Array.from({ length: 8 }, () => appCode(p, wrongFor(marcSecret))));
    const said = answers.map((a) => a.message).sort();
    expect(said).toEqual([...Array(4).fill("too many wrong codes"), ...Array(4).fill("wrong code")]);
    const since = new Date(rig.nowMs() - 1000).toISOString();
    const checked = await rig.db.pool.query<{ n: string }>(`SELECT count(*) AS n FROM sign_in WHERE person_id = 'per_ssomarc001' AND second_step <> 'none' AND at > $1`, [since]);
    expect(checked.rows[0]?.n, "only five tries were ever claimed and checked").toBe("5");
  });
});
