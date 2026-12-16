/**
 * svc-security-sign-in, SAML (SEC-04, SEC-06, SEC-07) and the high-risk rows H8, H9 and H18 of
 * docs/spec/security-roles.md section 9, on the real service (harness.ts) with a fake identity provider (idp.ts).
 * High-risk work (a sign-in): written first and seen failing; a seat that did not write these tests reads them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { CAMILLE, MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { fakeIdp } from "./idp.js";
import type { FakeIdp } from "./idp.js";
import { dbTestsRun } from "./pg.js";

let rig: Rig;
let idp: FakeIdp;
let marc = "";
let providerId = "";
let domainId = "";
let token = "";
const sp = () => ({ acs: `http://tramp.test/v1/auth/saml/${providerId}/acs`, audience: `http://tramp.test/v1/auth/saml/${providerId}/metadata` });
const start = async () => String((await rig.call("POST", "/v1/auth/start", { email: CAMILLE, provider: "saml" })).json["redirectUrl"] ?? "");
/** The identity provider's browser POST, as IdPs send it: application/x-www-form-urlencoded (SAMLResponse, RelayState). */
const post = async (samlResponse: string) => {
  const res = await rig.app.inject({
    method: "POST",
    url: `/v1/auth/saml/${providerId}/acs`,
    headers: { "content-type": "application/x-www-form-urlencoded" },
    payload: `SAMLResponse=${encodeURIComponent(samlResponse)}&RelayState=`,
  });
  const json = (res.body ? JSON.parse(res.body) : {}) as Record<string, unknown>;
  return { status: res.statusCode, json, code: (json["error"] as { code?: string } | undefined)?.code ?? null };
};

describe.skipIf(!dbTestsRun())("security sign-in: SAML", () => {
  beforeAll(async () => {
    rig = await startRig("sso_saml");
    idp = fakeIdp();
    marc = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" })) ?? "";
    await stepUpByEmail(rig, marc, MARC);
    expect((await rig.call("PUT", "/v1/security/settings", { methodsByRole: { member: ["email_code", "saml"] } }, marc)).status).toBe(200);
  }, 120_000);
  afterAll(async () => {
    idp?.close();
    await rig?.close();
  });

  it("SEC-04 a provider is added from its metadata; metadata that does not parse is invalid", async () => {
    const bad = await rig.call("POST", "/v1/security/providers", { name: "Aurore Entra", preset: "entra", metadataXml: "<nope/>", domains: ["tramp-sso.example"] }, marc);
    expect([bad.status, bad.code]).toEqual([400, "invalid"]);
    const added = await rig.call("POST", "/v1/security/providers", { name: "Aurore Entra", preset: "entra", metadataXml: idp.metadataXml, domains: ["tramp-sso.example"] }, marc);
    expect(added.status, JSON.stringify(added.json)).toBe(201);
    providerId = String(added.json["id"]);
    const domain = (added.json["domains"] as Array<{ id: string; dnsToken: string; verified: boolean }>)[0];
    expect(domain?.verified).toBe(false);
    domainId = domain?.id ?? "";
    token = domain?.dnsToken ?? "";
    const meta = await rig.app.inject({ method: "GET", url: `/v1/auth/saml/${providerId}/metadata` });
    expect([meta.statusCode, meta.body.includes(`entityID="${sp().audience}"`)]).toEqual([200, true]);
  });

  it("SEC-06 a domain with no DNS record stays 'not verified' and its SAML sign-in answers 'use another method'", async () => {
    const before = await rig.call("POST", `/v1/security/domains/${domainId}/check`, {}, marc);
    expect([before.status, before.json["verified"]]).toEqual([200, false]);
    expect((await rig.call("POST", "/v1/auth/start", { email: CAMILLE, provider: "saml" })).json["redirectUrl"]).toBeUndefined();
    rig.dns.set(`_tramp-challenge.tramp-sso.example`, [`tramp-verification=${token}`]);
    const after = await rig.call("POST", `/v1/security/domains/${domainId}/check`, {}, marc);
    expect([after.status, after.json["verified"]]).toEqual([200, true]);
  });

  it("SEC-07 a signed answer to tramp's own request opens Camille's session", async () => {
    const redirect = await start();
    expect(redirect).toContain("https://idp.example/sso?SAMLRequest=");
    const answer = await post(idp.answer({ email: CAMILLE, inResponseTo: idp.requestIdOf(redirect), ...sp() }));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(tokenOf(answer)).not.toBeNull();
  });

  it("H8 an answer signed by a key that is not the provider's opens no session", async () => {
    const forged = await post(idp.answer({ email: CAMILLE, inResponseTo: idp.requestIdOf(await start()), ...sp(), forge: true }));
    expect([forged.status, forged.code, tokenOf(forged)]).toEqual([403, "not_allowed", null]);
  });

  it("SEC-04 the provider's entity id is stored in idp_entity_id; an answer from another issuer opens no session", async () => {
    const row = await rig.db.pool.query<{ idp_entity_id: string }>(`SELECT idp_entity_id FROM identity_provider WHERE id = $1`, [providerId]);
    expect(row.rows[0]?.idp_entity_id).toBe(idp.entityId);
    const other = await post(idp.answer({ email: CAMILLE, inResponseTo: idp.requestIdOf(await start()), ...sp(), issuer: "https://another-idp.example/saml" }));
    expect([other.status, other.code, tokenOf(other)]).toEqual([403, "not_allowed", null]);
  });

  it("H9 an answer to no request tramp made opens no session", async () => {
    const unasked = await post(idp.answer({ email: CAMILLE, inResponseTo: "_not-a-tramp-request", ...sp() }));
    expect([unasked.status, unasked.code, tokenOf(unasked)]).toEqual([403, "not_allowed", null]);
  });

  it("H8 a signed answer for a domain that is no longer verified opens no session", async () => {
    const redirect = await start();
    rig.dns.delete(`_tramp-challenge.tramp-sso.example`);
    expect((await rig.call("POST", `/v1/security/domains/${domainId}/check`, {}, marc)).json["verified"]).toBe(false);
    const answer = await post(idp.answer({ email: CAMILLE, inResponseTo: idp.requestIdOf(redirect), ...sp() }));
    expect([answer.status, answer.code]).toEqual([403, "not_allowed"]);
    rig.dns.set(`_tramp-challenge.tramp-sso.example`, [`tramp-verification=${token}`]);
  });

  it("H18 removing the last SAML provider while a role signs in only by SAML is refused, naming the role", async () => {
    expect((await rig.call("PUT", "/v1/security/settings", { methodsByRole: { member: ["saml"] } }, marc)).status).toBe(200);
    const refused = await rig.call("DELETE", `/v1/security/providers/${providerId}`, undefined, marc);
    expect([refused.status, refused.code]).toEqual([409, "conflict"]);
    expect(refused.message).toContain("member");
    expect((await rig.call("PUT", "/v1/security/settings", { methodsByRole: { member: ["email_code"] } }, marc)).status).toBe(200);
    expect((await rig.call("DELETE", `/v1/security/providers/${providerId}`, undefined, marc)).status).toBe(200);
    const list = await rig.call("GET", "/v1/security/providers", undefined, marc);
    expect((list.json["providers"] as Array<{ state: string }>).map((p) => p.state)).toEqual(["disconnected"]);
  });
});
