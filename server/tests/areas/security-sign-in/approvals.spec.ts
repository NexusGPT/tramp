/**
 * svc-security-sign-in, the iPhone sign-in approval (SEC-20) and H13 of docs/spec/security-roles.md section 9, on
 * the real service (harness.ts). High-risk work (a sign-in): written first and seen failing; a seat that did not
 * write these tests reads them before the part counts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { CAMILLE, MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { dbTestsRun } from "./pg.js";

let rig: Rig;
let marcPhone = "";
let camille = "";
const ask = async () => {
  const a = await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-new-laptop" });
  expect([a.status, a.json["secondStep"]], `Marc's computer asks the iPhone: ${JSON.stringify(a.json)}`).toEqual([200, ["email_code", "iphone"]]);
  return { id: String(a.json["signInApprovalId"] ?? ""), number: Number(a.json["number"]), pending: String(a.json["pendingToken"] ?? ""), json: a.json };
};

describe.skipIf(!dbTestsRun())("security sign-in: the iPhone approval", () => {
  beforeAll(async () => {
    rig = await startRig("sso_phone");
    marcPhone = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-iphone-1" })) ?? "";
    await stepUpByEmail(rig, marcPhone, MARC);
    camille = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: CAMILLE, deviceToken: "camille-computer-1" })) ?? "";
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

  it("SEC-20 the iPhone shows three numbers, the computer's among them; the right pick opens the computer's session", async () => {
    const asked = await ask();
    expect(asked.json["secondStep"]).toContain("iphone");
    expect(asked.id).toMatch(/^sap_/);
    const push = rig.notices.filter((n) => n.kind === "sign_in_request" && n.recipientPersonId === "per_ssomarc001").at(-1);
    expect(push?.facts["choices"]).toContain(asked.number);
    const waiting = await rig.call("GET", "/v1/me/sign-in-approvals", undefined, marcPhone);
    const mine = (waiting.json["approvals"] as Array<{ id: string; choices: number[] }>).find((a) => a.id === asked.id);
    expect(mine?.choices).toHaveLength(3);
    expect(mine?.choices).toContain(asked.number);
    expect((await rig.call("GET", `/v1/auth/sign-in-approvals/${asked.id}`, undefined, asked.pending)).json["state"]).toBe("waiting");
    const answered = await rig.call("POST", `/v1/me/sign-in-approvals/${asked.id}/answer`, { number: asked.number }, marcPhone);
    expect([answered.status, answered.json["state"]]).toEqual([200, "approved"]);
    const opened = await rig.call("GET", `/v1/auth/sign-in-approvals/${asked.id}`, undefined, asked.pending);
    expect([opened.status, opened.json["state"], tokenOf(opened) === null]).toEqual([200, "approved", false]);
  });

  it("SEC-20 the three numbers are stored; a number not among them is invalid and the request stays", async () => {
    const asked = await ask();
    const row = await rig.db.pool.query<{ choices: number[] }>(`SELECT choices FROM sign_in_approval WHERE id = $1`, [asked.id]);
    const choices = row.rows[0]?.choices ?? [];
    expect([choices.length, new Set(choices).size, choices.includes(asked.number)]).toEqual([3, 3, true]);
    expect(rig.notices.find((n) => n.kind === "sign_in_request" && n.facts["choices"] !== undefined && JSON.stringify(n.facts["choices"]) === JSON.stringify(choices))).toBeDefined();
    const outside = [...Array(90).keys()].map((i) => i + 10).find((n) => !choices.includes(n));
    const bad = await rig.call("POST", `/v1/me/sign-in-approvals/${asked.id}/answer`, { number: outside }, marcPhone);
    expect([bad.status, bad.code]).toEqual([400, "invalid"]);
    expect((await rig.call("GET", `/v1/auth/sign-in-approvals/${asked.id}`, undefined, asked.pending)).json["state"]).toBe("waiting");
  });

  it("SEC-20 a wrong pick (one of the three) refuses and ends the computer's sign-in; a second answer is a conflict", async () => {
    const asked = await ask();
    const row = await rig.db.pool.query<{ choices: number[] }>(`SELECT choices FROM sign_in_approval WHERE id = $1`, [asked.id]);
    const wrong = (row.rows[0]?.choices ?? []).find((n) => n !== asked.number);
    expect(wrong).toBeDefined();
    expect((await rig.call("POST", `/v1/me/sign-in-approvals/${asked.id}/answer`, { number: wrong }, marcPhone)).json["state"]).toBe("refused");
    const poll = await rig.call("GET", `/v1/auth/sign-in-approvals/${asked.id}`, undefined, asked.pending);
    expect([poll.status, poll.json["state"], tokenOf(poll)], "N3: the computer shows 'refused', not 'expired'").toEqual([200, "refused", null]);
    const byMail = await rig.call("POST", "/v1/auth/second-step/email", { pendingToken: asked.pending });
    expect([byMail.status, byMail.code]).toEqual([403, "not_allowed"]);
    const again = await rig.call("POST", `/v1/me/sign-in-approvals/${asked.id}/answer`, { number: asked.number }, marcPhone);
    expect([again.status, again.code]).toEqual([409, "conflict"]);
  });

  it("H13 Camille's iPhone answering Marc's approval gets not_found, and the approval stays waiting", async () => {
    const asked = await ask();
    const stranger = await rig.call("POST", `/v1/me/sign-in-approvals/${asked.id}/answer`, { number: asked.number }, camille);
    expect([stranger.status, stranger.code]).toEqual([404, "not_found"]);
    expect((await rig.call("GET", `/v1/auth/sign-in-approvals/${asked.id}`, undefined, asked.pending)).json["state"]).toBe("waiting");
  });

  it("SEC-20 a request answered after 5 minutes is a conflict", async () => {
    const asked = await ask();
    rig.later(6);
    const late = await rig.call("POST", `/v1/me/sign-in-approvals/${asked.id}/answer`, { number: asked.number }, marcPhone);
    expect([late.status, late.code]).toEqual([409, "conflict"]);
  });
});
