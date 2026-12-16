/**
 * svc-security-sign-in, SEC-17 step-up on the administrator's sign-in settings: PUT
 * /v1/security/settings and adding, changing or removing an identity provider need a fresh proof of THIS session,
 * checked by requireFreshStepUp (server/src/areas/security-sign-in/step-up.ts), the function other areas call too.
 * Each rule is shown red by a mutation; a seat that did not write these tests reads them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { fakeIdp } from "./idp.js";
import type { FakeIdp } from "./idp.js";
import { dbTestsRun } from "./pg.js";

let rig: Rig;
let idp: FakeIdp;
let marc = "";
let providerId = "";
const providers = async () => Number((await rig.db.pool.query<{ n: string }>(`SELECT count(*) AS n FROM identity_provider WHERE state = 'active'`)).rows[0]?.n);
const strict = async () => (await rig.db.pool.query<{ s: boolean }>(`SELECT strict_two_step AS s FROM security_setting WHERE organisation_id = 'org_ssogroup01'`)).rows[0]?.s ?? false;

describe.skipIf(!dbTestsRun())("security sign-in: step-up on the sign-in settings and providers", () => {
  beforeAll(async () => {
    rig = await startRig("sso_step_up_admin");
    idp = fakeIdp();
    marc = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" })) ?? "";
  }, 120_000);
  afterAll(async () => {
    idp?.close();
    await rig?.close();
  });

  it("SEC-17 with no fresh proof, the settings and a new provider are refused and nothing changes; a fresh email code lets them through", async () => {
    expect((await rig.call("PUT", "/v1/security/settings", { strictTwoStep: true }, marc)).status).toBe(403);
    const body = { name: "Aurore Entra", preset: "entra", metadataXml: idp.metadataXml, domains: ["tramp-sso.example"] };
    expect((await rig.call("POST", "/v1/security/providers", body, marc)).status).toBe(403);
    expect([await strict(), await providers()]).toEqual([false, 0]);
    await stepUpByEmail(rig, marc, MARC);
    expect((await rig.call("PUT", "/v1/security/settings", { strictTwoStep: true }, marc)).status).toBe(200);
    const added = await rig.call("POST", "/v1/security/providers", body, marc);
    expect(added.status, JSON.stringify(added.json)).toBe(201);
    providerId = String(added.json["id"]);
    expect([await strict(), await providers()]).toEqual([true, 1]);
  });

  it("SEC-17 an 11-minute-old proof refuses changing or removing a provider, and the settings", async () => {
    const id = providerId;
    rig.later(11);
    const refused = [
      await rig.call("PATCH", `/v1/security/providers/${id}`, { name: "Aurore Entra 2" }, marc),
      await rig.call("DELETE", `/v1/security/providers/${id}`, undefined, marc),
      await rig.call("PUT", "/v1/security/settings", { strictTwoStep: false }, marc),
    ];
    expect(refused.map((r) => [r.status, r.code])).toEqual([[403, "not_allowed"], [403, "not_allowed"], [403, "not_allowed"]]);
    expect([await strict(), await providers()]).toEqual([true, 1]);
  });

  it("SEC-17 the proof belongs to its session: Marc's other session cannot change the settings with it", async () => {
    await stepUpByEmail(rig, marc, MARC);
    expect((await rig.call("PUT", "/v1/security/settings", { strictTwoStep: false }, marc)).status).toBe(200);
    const other = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-other-laptop" })) ?? "";
    expect(other.length).toBeGreaterThan(15);
    expect((await rig.call("PUT", "/v1/security/settings", { strictTwoStep: true }, other)).status).toBe(403);
    expect(await strict()).toBe(false);
  });
});
