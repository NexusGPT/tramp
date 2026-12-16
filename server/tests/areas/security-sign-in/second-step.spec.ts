/**
 * svc-security-sign-in, P1 rows SEC-14, SEC-16 and SEC-21 of docs/spec/security-roles.md section 3, each asserting
 * its "Check that can fail" cell on the real service (harness.ts). High-risk work (a sign-in): written first and
 * seen failing; a seat that did not write these tests must read them before the part counts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { totpAt } from "../../../src/areas/security-sign-in/totp.js";
import { oauthSignIn, stepUpByEmail, tokenOf } from "./flow.js";
import { CAMILLE, MARC, startRig } from "./harness.js";
import type { Rig } from "./harness.js";
import { dbTestsRun } from "./pg.js";

let rig: Rig;
let marc = "";
let secret = "";
const ms = (device: string) => oauthSignIn(rig, { provider: "microsoft", email: MARC, deviceToken: device });
const linkOf = (personId: string): string => {
  const n = [...rig.notices].reverse().find((x) => x.kind === "sign_in_alert" && x.recipientPersonId === personId);
  return String(n?.facts["protectUrl"] ?? "").split("/").pop() ?? "";
};

describe.skipIf(!dbTestsRun())("security sign-in: authenticator apps, trusted devices, sign-in alerts", () => {
  beforeAll(async () => {
    rig = await startRig("sso_second");
    marc = tokenOf(await ms("marc-computer-1")) ?? "";
  }, 120_000);
  afterAll(async () => {
    await rig?.close();
  });

  it("SEC-14 A sixth authenticator app is refused with 'at most 5 apps'", async () => {
    await stepUpByEmail(rig, marc, MARC);
    for (let i = 1; i <= 5; i++) {
      const added = await rig.call("POST", "/v1/me/authenticators", { name: `App ${i}` }, marc);
      expect(added.status, JSON.stringify(added.json)).toBe(201);
      if (i === 1) secret = String(added.json["secret"]);
    }
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    const sixth = await rig.call("POST", "/v1/me/authenticators", { name: "App 6" }, marc);
    expect([sixth.status, sixth.code, sixth.message]).toEqual([409, "conflict", "at most 5 apps"]);
    const stored = await rig.db.pool.query<{ n: string; leaked: string }>(
      `SELECT count(*) AS n, count(*) FILTER (WHERE secret_ciphertext LIKE '%' || $1 || '%') AS leaked FROM authenticator`,
      [secret],
    );
    expect([stored.rows[0]?.n, stored.rows[0]?.leaked]).toEqual(["5", "0"]);
  });

  it("SEC-16 A device trusted yesterday asks no second step; after a reset it asks again", async () => {
    expect((await rig.call("PUT", "/v1/security/settings", { methodsByRole: { finance_lead: ["email_code", "microsoft"] } }, marc)).status).toBe(200);
    for (let i = 0; i < 3; i++) expect((await oauthSignIn(rig, { provider: "google", email: MARC, deviceToken: "marc-laptop-2" })).status).toBe(403);
    const first = await ms("marc-laptop-2");
    expect(tokenOf(first), JSON.stringify(first.json)).toBeNull();
    expect(first.json["secondStep"]).toContain("authenticator");
    const proved = await rig.call("POST", "/v1/auth/second-step", {
      pendingToken: first.json["pendingToken"],
      kind: "authenticator",
      code: totpAt(secret, rig.nowMs()),
      trustDevice: true,
    });
    expect(proved.status, JSON.stringify(proved.json)).toBe(200);
    expect(tokenOf(proved)).not.toBeNull();
    const link = linkOf("per_ssomarc001");
    rig.later(20 * 60);
    expect(tokenOf(await ms("marc-laptop-2")), "trusted yesterday: no second step").not.toBeNull();
    expect(tokenOf(await ms("marc-tablet-3")), "an untrusted device still asks (the risk signal stands)").toBeNull();
    const reset = await rig.call("POST", `/v1/auth/protect/${link}`, { choice: "sign_out_and_reset" });
    expect(reset.status, JSON.stringify(reset.json)).toBe(200);
    expect((await rig.call("GET", "/v1/me", undefined, tokenOf(proved) ?? "")).status, "a session opened before the reset ends with it").toBe(401);
    const live = await rig.db.pool.query<{ n: string }>(`SELECT count(*) AS n FROM trusted_device WHERE person_id = 'per_ssomarc001' AND revoked_at IS NULL`);
    expect(live.rows[0]?.n, "the reset revokes every trusted device (the revocation alone)").toBe("0");
    const after = await ms("marc-laptop-2");
    expect(tokenOf(after), "after a reset the trusted device asks again").toBeNull();
    expect(after.json["pendingToken"]).toEqual(expect.any(String));
  });

  it("SEC-21 The alert lists device, IP, place, network, method, date and time; a link used after 48 hours shows 'link expired'", async () => {
    const answer = await oauthSignIn(rig, { provider: "microsoft", email: CAMILLE, deviceToken: "camille-new-laptop" });
    expect(tokenOf(answer)).not.toBeNull();
    const alert = [...rig.notices].reverse().find((n) => n.kind === "sign_in_alert" && n.recipientPersonId === "per_ssocamille");
    expect(Object.keys(alert?.facts ?? {}).sort()).toEqual(["date", "device", "ip", "method", "network", "place", "protectUrl", "time"]);
    expect(alert?.facts["method"]).toBe("microsoft");
    const link = linkOf("per_ssocamille");
    const open = await rig.call("GET", `/v1/auth/protect/${link}`);
    expect(open.status, JSON.stringify(open.json)).toBe(200);
    expect(JSON.stringify(open.json)).not.toMatch(/"token"/);
    rig.later(49 * 60);
    const late = await rig.call("POST", `/v1/auth/protect/${link}`, { choice: "sign_out" });
    expect([late.status, late.code, late.message]).toEqual([404, "not_found", "link expired"]);
  });
});
