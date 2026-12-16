/**
 * svc-security-sign-in, P1 rows SEC-02, SEC-12 and SEC-03 of docs/spec/security-roles.md section 3, each asserting
 * its "Check that can fail" cell on the real service (harness.ts). High-risk work (a sign-in): written first and
 * seen failing; a seat that did not write these tests must read them before the part counts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { CAMILLE, MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { dbTestsRun } from "./pg.js";

let rig: Rig;

describe.skipIf(!dbTestsRun())("security sign-in: Microsoft, sign out everywhere, methods per role", () => {
  beforeAll(async () => {
    rig = await startRig("sso_signin");
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("SEC-02 Marc signs in with Microsoft and lands on his To do", async () => {
    const answer = await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const token = tokenOf(answer);
    expect(token).not.toBeNull();
    const todo = await rig.call("GET", "/v1/todo", undefined, token ?? "");
    expect(todo.status, JSON.stringify(todo.json)).toBe(200);
    // The check can fail the other way: an account no organisation knows gets "no access" and no person row.
    const stranger = await oauthSignIn(rig, { provider: "microsoft", email: "nobody@outlook.example", deviceToken: "x-device-1" });
    expect([stranger.status, stranger.code]).toEqual([403, "not_allowed"]);
    const rows = await rig.db.pool.query(`SELECT 1 FROM person WHERE email = 'nobody@outlook.example'`);
    expect(rows.rowCount).toBe(0);
  });

  it("SEC-12 Sign out everywhere: the phone's next call answers signed_out", async () => {
    const computer = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" }));
    const phone = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-iphone-1" }));
    expect([computer === null, phone === null]).toEqual([false, false]);
    expect((await rig.call("GET", "/v1/me", undefined, phone ?? "")).status).toBe(200);
    const out = await rig.call("DELETE", "/v1/auth/sessions", undefined, computer ?? "");
    expect(out.status, JSON.stringify(out.json)).toBe(200);
    const next = await rig.call("GET", "/v1/me", undefined, phone ?? "");
    expect([next.status, next.code]).toEqual([401, "signed_out"]);
    // Camille's own session is not Marc's: it stays.
    const camille = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: CAMILLE, deviceToken: "camille-computer-1" }));
    expect((await rig.call("GET", "/v1/me", undefined, camille ?? "")).status).toBe(200);
  });

  it("SEC-03 Unticking the last method of Employee shows 'each role keeps one way in' and saves nothing", async () => {
    const marc = tokenOf(await oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: "marc-computer-1" })) ?? "";
    await stepUpByEmail(rig, marc, MARC);
    const saved = await rig.call("PUT", "/v1/security/settings", { methodsByRole: { employee: ["email_code"], finance_lead: ["email_code", "microsoft"] } }, marc);
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    const refused = await rig.call("PUT", "/v1/security/settings", { methodsByRole: { employee: [], finance_lead: ["microsoft"] } }, marc);
    expect([refused.status, refused.code]).toEqual([400, "invalid"]);
    expect(JSON.stringify(refused.json)).toContain("each role keeps one way in");
    const now = await rig.call("GET", "/v1/security/settings", undefined, marc);
    expect(now.json["methodsByRole"]).toEqual({ employee: ["email_code"], finance_lead: ["email_code", "microsoft"] });
    // The saved set applies at the next sign-in: Google is now off for a finance lead.
    const google = await oauthSignIn(rig, { provider: "google", email: MARC, deviceToken: "marc-computer-1" });
    expect([google.status, google.code]).toEqual([403, "not_allowed"]);
  });
});
