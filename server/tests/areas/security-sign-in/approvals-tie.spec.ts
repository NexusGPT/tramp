/**
 * svc-security-sign-in, the iPhone approval tied to ONE pending sign-in (F3, SEC-20) and offered after the email code
 * (section 6, SEC-18), on the real service (harness.ts). Each test is shown red by a mutation of its rule; a seat
 * that did not write these tests reads them before the part counts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { CAMILLE, MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { dbTestsRun } from "./pg.js";

let rig: Rig;
let marcPhone = "";
const ask = async () => {
  const a = await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-new-laptop" });
  expect([a.status, a.json["secondStep"]], `Marc's computer asks the iPhone: ${JSON.stringify(a.json)}`).toEqual([200, ["email_code", "iphone"]]);
  return { id: String(a.json["signInApprovalId"] ?? ""), number: Number(a.json["number"]), pending: String(a.json["pendingToken"] ?? "") };
};
const codeSignIn = async (email: string, deviceToken: string) => {
  await rig.call("POST", "/v1/auth/code", { email, purpose: "sign_in" });
  const code = (await rig.ports.sender.sent()).filter((m) => m.to === email).at(-1)?.code ?? "";
  return rig.call("POST", "/v1/auth/session", { email, code, deviceToken });
};
const poll = (id: string, pending: string) => rig.call("GET", `/v1/auth/sign-in-approvals/${id}`, undefined, pending);
const pick = (id: string, number: number) => rig.call("POST", `/v1/me/sign-in-approvals/${id}/answer`, { number }, marcPhone);

describe.skipIf(!dbTestsRun())("security sign-in: an iPhone approval belongs to one sign-in", () => {
  beforeAll(async () => {
    rig = await startRig("sso_phone_tie");
    marcPhone = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-iphone-1" })) ?? "";
    await stepUpByEmail(rig, marcPhone, MARC);
    const camille = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: CAMILLE, deviceToken: "camille-computer-1" })) ?? "";
    await stepUpByEmail(rig, camille, CAMILLE);
    expect((await rig.call("POST", "/v1/me/authenticators", { name: "Camille's app" }, camille)).status).toBe(201);
    await rig.db.pool.query(
      `INSERT INTO device_registration (person_id, device_id, push_token, platform, environment, registered_at, updated_at) VALUES ('per_ssomarc001', 'iphone-marc', $1, 'ios', 'sandbox', now(), now())`,
      ["ab".repeat(32)],
    );
    expect((await rig.call("PUT", "/v1/security/settings", { methodsByRole: { finance_lead: ["email_code", "microsoft"] } }, marcPhone)).status).toBe(200);
    for (let i = 0; i < 3; i++) await oauthSignIn(rig, { provider: "google", email: MARC, deviceToken: "marc-new-laptop" });
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("F3 another pending sign-in (Marc's own or Camille's) cannot read or use an approval; it opens one session, once", async () => {
    const first = await ask();
    const second = await ask();
    expect((await poll(second.id, first.pending)).status).toBe(404);
    const hers = String((await codeSignIn(CAMILLE, "camille-laptop-1")).json["pendingToken"] ?? "");
    expect((await poll(second.id, hers)).status).toBe(404);
    expect((await pick(second.id, second.number)).json["state"]).toBe("approved");
    const stolen = await poll(second.id, first.pending);
    expect([stolen.status, tokenOf(stolen)]).toEqual([404, null]);
    const opened = await poll(second.id, second.pending);
    expect([opened.status, opened.json["state"], tokenOf(opened) === null]).toEqual([200, "approved", false]);
    const twice = await poll(second.id, second.pending);
    expect([twice.status, twice.code, tokenOf(twice)]).toEqual([403, "not_allowed", null]);
  });

  it("SEC-18 after the email code, a finance lead with an iPhone and no app is offered the iPhone (strict two-step too)", async () => {
    const first = await codeSignIn(MARC, "marc-laptop-mail");
    expect([first.status, first.json["secondStep"], tokenOf(first)], JSON.stringify(first.json)).toEqual([200, ["iphone"], null]);
    const id = String(first.json["signInApprovalId"]);
    expect((await pick(id, Number(first.json["number"]))).json["state"]).toBe("approved");
    const opened = await poll(id, String(first.json["pendingToken"]));
    expect([opened.status, tokenOf(opened) === null]).toEqual([200, false]);
    expect((await rig.call("PUT", "/v1/security/settings", { strictTwoStep: true }, marcPhone)).status).toBe(200);
    rig.later(1);
    const strict = await codeSignIn(MARC, "marc-laptop-strict");
    expect([strict.status, strict.json["secondStep"]], JSON.stringify(strict.json)).toEqual([200, ["iphone"]]);
  });
});
