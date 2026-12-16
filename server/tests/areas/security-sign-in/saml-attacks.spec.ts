/**
 * svc-security-sign-in, SAML answers an attacker can make (H8, H9 of docs/spec/security-roles.md section 9) on the
 * real service with fake identity providers (idp.ts): another audience, an expired assertion, the same answer twice,
 * a second provider of the same organisation, and a provider of ANOTHER organisation answering for Camille.
 * Each test is shown red by a mutation of its rule; a seat that did not write these tests reads them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { CAMILLE, MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { fakeIdp } from "./idp.js";
import type { FakeIdp } from "./idp.js";
import { dbTestsRun } from "./pg.js";

let rig: Rig;
const idps: FakeIdp[] = [];
const provider = { aurore: "", auroreTwo: "", other: "" };
const sp = (id: string) => ({ acs: `http://tramp.test/v1/auth/saml/${id}/acs`, audience: `http://tramp.test/v1/auth/saml/${id}/metadata` });
const start = async () => String((await rig.call("POST", "/v1/auth/start", { email: CAMILLE, provider: "saml" })).json["redirectUrl"] ?? "");
const post = async (providerId: string, samlResponse: string) => {
  const res = await rig.app.inject({ method: "POST", url: `/v1/auth/saml/${providerId}/acs`, headers: { "content-type": "application/x-www-form-urlencoded" }, payload: `SAMLResponse=${encodeURIComponent(samlResponse)}&RelayState=` });
  const json = (res.body ? JSON.parse(res.body) : {}) as Record<string, unknown>;
  return { status: res.statusCode, json, code: (json["error"] as { code?: string } | undefined)?.code ?? null };
};
/** Adds a provider for `domain` and, when `verify`, publishes and checks its DNS record. */
async function addProvider(token: string, idp: FakeIdp, domain: string, verify: boolean): Promise<string> {
  const added = await rig.call("POST", "/v1/security/providers", { name: `IdP of ${domain}`, preset: "entra", metadataXml: idp.metadataXml, domains: [domain] }, token);
  expect(added.status, JSON.stringify(added.json)).toBe(201);
  const d = (added.json["domains"] as Array<{ id: string; dnsToken: string }>)[0];
  if (verify && d) {
    rig.dns.set(`_tramp-challenge.${domain}`, [`tramp-verification=${d.dnsToken}`]);
    expect((await rig.call("POST", `/v1/security/domains/${d.id}/check`, {}, token)).json["verified"]).toBe(true);
  }
  return String(added.json["id"]);
}

describe.skipIf(!dbTestsRun())("security sign-in: SAML answers an attacker makes", () => {
  beforeAll(async () => {
    rig = await startRig("sso_saml_attacks");
    idps.push(fakeIdp(), fakeIdp("https://idp-two.example/saml"), fakeIdp("https://idp-other.example/saml"));
    const [a, a2, b] = idps;
    if (!a || !a2 || !b) throw new Error("three fake providers");
    const marc = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" })) ?? "";
    await stepUpByEmail(rig, marc, MARC);
    expect((await rig.call("PUT", "/v1/security/settings", { methodsByRole: { member: ["email_code", "saml"] } }, marc)).status).toBe(200);
    provider.aurore = await addProvider(marc, a, "tramp-sso.example", true);
    provider.auroreTwo = await addProvider(marc, a2, "aurore-two.example", true);
    const beatrix = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: "beatrix@other-sso.example", deviceToken: "beatrix-computer-1" })) ?? "";
    await stepUpByEmail(rig, beatrix, "beatrix@other-sso.example");
    provider.other = await addProvider(beatrix, b, "other-sso.example", true);
  }, 120_000);
  afterAll(async () => {
    for (const i of idps) i.close();
    await rig?.close();
  });

  it("H8 an answer for another audience (another provider's tramp address) opens no session", async () => {
    const a = idps[0];
    const answer = await post(provider.aurore, a?.answer({ email: CAMILLE, inResponseTo: a.requestIdOf(await start()), acs: sp(provider.aurore).acs, audience: sp(provider.other).audience }) ?? "");
    expect([answer.status, answer.code, tokenOf(answer)]).toEqual([403, "not_allowed", null]);
  });

  it("H8 an assertion past its NotOnOrAfter (10 minutes old) opens no session", async () => {
    const a = idps[0];
    const answer = await post(provider.aurore, a?.answer({ email: CAMILLE, inResponseTo: a.requestIdOf(await start()), ...sp(provider.aurore), ageMs: 600_000 }) ?? "");
    expect([answer.status, answer.code, tokenOf(answer)]).toEqual([403, "not_allowed", null]);
  });

  it("H9 the same answer posted twice opens one session only", async () => {
    const a = idps[0];
    const once = a?.answer({ email: CAMILLE, inResponseTo: a.requestIdOf(await start()), ...sp(provider.aurore) }) ?? "";
    expect((await post(provider.aurore, once)).status).toBe(200);
    const replay = await post(provider.aurore, once);
    expect([replay.status, replay.code, tokenOf(replay)]).toEqual([403, "not_allowed", null]);
  });

  it("H8 a second provider of the same organisation cannot sign in Camille, whose domain is the first's", async () => {
    const a2 = idps[1];
    const answer = await post(provider.auroreTwo, a2?.answer({ email: CAMILLE, inResponseTo: a2.requestIdOf(await start()), ...sp(provider.auroreTwo) }) ?? "");
    expect([answer.status, answer.code, tokenOf(answer)]).toEqual([403, "not_allowed", null]);
  });

  it("H8 another organisation's provider answering for Camille opens no session", async () => {
    const b = idps[2];
    const answer = await post(provider.other, b?.answer({ email: CAMILLE, inResponseTo: b.requestIdOf(await start()), ...sp(provider.other) }) ?? "");
    expect([answer.status, answer.code, tokenOf(answer)]).toEqual([403, "not_allowed", null]);
  });

  it("H8 a person of organisation A on organisation B's verified domain is never signed in by B's provider", async () => {
    // an outside accountant of A whose email is on B's domain: only the organisation check can refuse this one
    await rig.db.pool.query(
      `INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES ('per_ssoaccount', 'org_ssogroup01', 'Outside Accountant', 'accountant@other-sso.example', 'active', 'member', true, now())`,
    );
    const b = idps[2];
    const answer = await post(provider.other, b?.answer({ email: "accountant@other-sso.example", inResponseTo: b.requestIdOf(await start()), ...sp(provider.other) }) ?? "");
    expect([answer.status, answer.code, tokenOf(answer)]).toEqual([403, "not_allowed", null]);
  });
});
