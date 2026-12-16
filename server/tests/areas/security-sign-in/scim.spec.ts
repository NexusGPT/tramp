/**
 * svc-security-sign-in, SCIM provisioning (SEC-51, SEC-55) and H15 of docs/spec/security-roles.md section 9, on the
 * real service (harness.ts). The scim connections are written here the way their owning part will (issueScimToken).
 * High-risk work (people and access): written first and seen failing; a seat that did not write them reads them.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { issueScimToken } from "../../../src/areas/security-sign-in/scim.js";
import { oauthSignIn, tokenOf } from "./flow.js";
import { CAMILLE, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { dbTestsRun } from "./pg.js";

let rig: Rig;
let tokenA = "";
let tokenB = "";
const scim = async (method: string, url: string, token: string, body?: unknown) => {
  const res = await rig.app.inject({ method: method as "GET", url, headers: { authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { payload: body as object }) });
  return { status: res.statusCode, json: (res.body ? JSON.parse(res.body) : {}) as Record<string, unknown>, type: String(res.headers["content-type"] ?? "") };
};
async function connect(id: string, org: string, kind: "scim" | "hr" = "scim"): Promise<string> {
  const issued = issueScimToken(Buffer.alloc(32, 7), id);
  await rig.db.pool.query(
    `INSERT INTO connection (id, entity_id, organisation_id, kind, provider, state, label, secret_ciphertext, secret_set_at) VALUES ($1, NULL, $2, $4, $4, 'connected', 'Okta SCIM', $3, now())`,
    [id, org, issued.secretCiphertext, kind],
  );
  return issued.token;
}

describe.skipIf(!dbTestsRun())("security sign-in: SCIM", () => {
  beforeAll(async () => {
    rig = await startRig("sso_scim");
    tokenA = await connect("con_scimaurore1", "org_ssogroup01");
    tokenB = await connect("con_scimother01", "org_ssoother01");
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("SEC-51 a SCIM call with a wrong or revoked token answers 401 with SCIM's error body", async () => {
    const wrong = await scim("GET", "/scim/v2/Users", `${tokenA.split(".")[0]}.not-the-secret-at-all`);
    expect([wrong.status, (wrong.json["schemas"] as string[])[0]]).toEqual([401, "urn:ietf:params:scim:api:messages:2.0:Error"]);
    expect((await scim("GET", "/scim/v2/ServiceProviderConfig", tokenA)).status).toBe(200);
    await rig.db.pool.query(`UPDATE connection SET state = 'disconnected' WHERE id = 'con_scimother01'`);
    expect((await scim("GET", "/scim/v2/Users", tokenB)).status).toBe(401);
    await rig.db.pool.query(`UPDATE connection SET state = 'connected' WHERE id = 'con_scimother01'`);
  });

  it("4a the secret of another kind of connection (an HR sync) is no SCIM token", async () => {
    const hr = await connect("con_hrsyncaur1", "org_ssogroup01", "hr");
    expect((await scim("GET", "/scim/v2/Users", hr)).status).toBe(401);
  });

  it("SEC-51 the provider creates, finds and deactivates a person; a second create of one email is a conflict", async () => {
    const made = await scim("POST", "/scim/v2/Users", tokenA, { userName: "sophie@tramp-sso.example", name: { givenName: "Sophie", familyName: "Laurent" }, active: true });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const id = String(made.json["id"]);
    expect((await scim("POST", "/scim/v2/Users", tokenA, { userName: "sophie@tramp-sso.example" })).status).toBe(409);
    const found = await scim("GET", `/scim/v2/Users?filter=${encodeURIComponent('userName eq "sophie@tramp-sso.example"')}`, tokenA);
    expect([found.json["totalResults"], (found.json["Resources"] as Array<{ id: string }>)[0]?.id]).toEqual([1, id]);
    const off = await scim("PATCH", `/scim/v2/Users/${id}`, tokenA, { schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"], Operations: [{ op: "replace", path: "active", value: false }] });
    expect([off.status, off.json["active"]]).toEqual([200, false]);
    const row = await rig.db.pool.query<{ status: string; managed_by: string }>(`SELECT status, managed_by FROM person WHERE id = $1`, [id]);
    expect(row.rows[0]).toEqual({ status: "inactive", managed_by: "scim" });
  });

  it("H15 organisation B's SCIM token reading a person of A answers 404, and lists none of A's people", async () => {
    const cross = await scim("GET", "/scim/v2/Users/per_ssomarc001", tokenB);
    expect(cross.status).toBe(404);
    const list = await scim("GET", "/scim/v2/Users", tokenB);
    expect((list.json["Resources"] as Array<{ userName: string }>).map((u) => u.userName)).toEqual(["beatrix@other-sso.example"]);
    expect((await scim("DELETE", "/scim/v2/Users/per_ssomarc001", tokenB)).status).toBe(404);
    expect((await rig.db.pool.query<{ status: string }>(`SELECT status FROM person WHERE id = 'per_ssomarc001'`)).rows[0]?.status).toBe("active");
  });

  it("F4 H4 deactivating Camille by SCIM ends her open session (401) and refuses her next sign-in, by Microsoft or email code", async () => {
    const session = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: CAMILLE, deviceToken: "camille-computer-1" })) ?? "";
    expect((await rig.call("GET", "/v1/me", undefined, session)).status).toBe(200);
    const off = await scim("PATCH", "/scim/v2/Users/per_ssocamille", tokenA, { Operations: [{ op: "replace", path: "active", value: false }] });
    expect([off.status, off.json["active"]]).toEqual([200, false]);
    expect((await rig.call("GET", "/v1/me", undefined, session)).status).toBe(401);
    const again = await oauthSignIn(rig, { provider: "microsoft", email: CAMILLE, deviceToken: "camille-computer-1" });
    expect([again.status, tokenOf(again)]).toEqual([403, null]);
    await rig.call("POST", "/v1/auth/code", { email: CAMILLE, purpose: "sign_in" });
    const code = (await rig.ports.sender.sent()).filter((m) => m.to === CAMILLE).at(-1)?.code ?? "";
    const byCode = await rig.call("POST", "/v1/auth/session", { email: CAMILLE, code });
    expect([byCode.status, tokenOf(byCode)]).toEqual([403, null]);
    const rows = await rig.db.pool.query<{ n: string }>(`SELECT count(*) AS n FROM "session" s JOIN "user" u ON u.id = s."userId" WHERE lower(u.email) = $1`, [CAMILLE]);
    expect(rows.rows[0]?.n, "her session rows are gone, whatever the core rule says").toBe("0");
    const back = await scim("PATCH", "/scim/v2/Users/per_ssocamille", tokenA, { Operations: [{ op: "replace", path: "active", value: true }] });
    expect([back.status, back.json["active"]]).toEqual([200, true]);
    expect((await rig.call("GET", "/v1/me", undefined, session)).status, "a reactivation never brings the old session back").toBe(401);
  });
});
