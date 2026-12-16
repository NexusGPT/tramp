import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectRefused, expectStatus, freshEmail, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import type { Answer } from "../../high-risk/rig.js";
import { NO_DB, LUMEN, MARC, SOFIA, errorOf, startRolesRig } from "./roles-rig.js";
import type { RolesRig } from "./roles-rig.js";

/**
 * H4 and SEC-48 (security-roles.md R8, docs/CORE-SEAMS-V2.md): deactivating writes `inactive` and ends every session
 * of the person; core/access.ts gives no session to an inactive, draft or expired-invite person, so their calls answer
 * 401 signed_out; only a holder of manage_people deactivates or reactivates; a used or withdrawn invite link is gone.
 */
const T = { timeout: TEST_TIMEOUT_MS };
let a: RolesRig;
let movement = "";
const signedOut = (r: Answer) => [r.status, errorOf(r).code];
const sessionsOf = (email: string) => a.rig.sql(`SELECT count(*) FROM "session" s JOIN "user" u ON u.id = s."userId" WHERE lower(u.email) = '${email}'`)[0]?.[0];

beforeAll(async () => {
  if (NO_DB) return;
  a = await startRolesRig("secinactive", ["marc", "sofia", "camille"]);
  movement = a.rig.sql(`SELECT id FROM movement WHERE entity_id = '${LUMEN}' ORDER BY id LIMIT 1`)[0]?.[0] ?? "";
}, RIG_TIMEOUT_MS);
afterAll(async () => void (await a?.rig.close()), RIG_TIMEOUT_MS);

describe.skipIf(NO_DB)("H4 an inactive person has no session", () => {
  it("H4 only a holder of manage_people deactivates or reactivates (a member answers 403)", T, async () => {
    const r = await a.call("camille", "POST", "/v1/people/deactivate", { personIds: [SOFIA], handOver: "manager" });
    expect(r.status, "Camille, a member, deactivates Sofia").toBe(403);
    expect(a.rig.sql(`SELECT status FROM person WHERE id = '${SOFIA}'`)[0]?.[0]).toBe("active");
    expect((await a.call("camille", "POST", "/v1/people/reactivate", { personIds: [SOFIA] })).status, "nor reactivates").toBe(403);
  });

  it("H4 deactivating writes inactive and ends every session at once; reactivated, she signs in again", T, async () => {
    expectStatus(await a.call("sofia", "GET", `/v1/movements/${movement}`), 200, "active Sofia reads a movement");
    expect(Number(sessionsOf("sofia@centres-example.test")), "Sofia holds a session").toBeGreaterThan(0);
    const done = await a.ok<{ people: Array<{ state: string }> }>("marc", "POST", "/v1/people/deactivate", { personIds: [SOFIA], handOver: "manager" });
    expect(done.people[0]?.state, "the answer says inactive").toBe("inactive");
    expect(a.rig.sql(`SELECT status FROM person WHERE id = '${SOFIA}'`)[0]?.[0], "the row says inactive").toBe("inactive");
    expect(sessionsOf("sofia@centres-example.test"), "every session of hers is deleted").toBe("0");
    for (const url of ["/v1/me/security", `/v1/movements/${movement}`]) expect(signedOut(await a.call("sofia", "GET", url)), `GET ${url}`).toEqual([401, "signed_out"]);
    await a.ok("marc", "POST", "/v1/people/reactivate", { personIds: [SOFIA] });
    await a.signInAs("sofia-back", "sofia@centres-example.test");
    expectStatus(await a.call("sofia-back", "GET", "/v1/me/security"), 200, "reactivated, a new sign-in works");
  });

  it("H4 a session of an inactive person found in the database (another server) answers 401 at its next call", T, async () => {
    a.rig.sql(`UPDATE person SET status = 'inactive' WHERE id = '${SOFIA}'`);
    expect(signedOut(await a.call("sofia-back", "GET", "/v1/me/security"))).toEqual([401, "signed_out"]);
    a.rig.sql(`UPDATE person SET status = 'active' WHERE id = '${SOFIA}'`);
  });

  it("SEC-48 an expired invite or a draft is never accepted: their sign-in gives no usable session", T, async () => {
    for (const draft of [false, true]) {
      const email = freshEmail(draft ? "drafty" : "expiry");
      const p = (await a.ok<{ people: Array<{ id: string }> }>("marc", "POST", "/v1/people/bulk", { people: [{ name: "Late Comer", email, draft }] }, 201)).people[0]?.id ?? "";
      if (!draft) a.rig.sql(`UPDATE person SET status = 'invite_expired' WHERE id = '${p}'`);
      // The sign-in steps by hand, so every answer is checked: the code is sent (202), then opening the session is refused
      // with an exact code: 401 signed_out (this core gives the person no session) or 403 not_allowed (if svc-security-sign-in
      // refuses first). Never a 500, never a session.
      expectStatus(await a.rig.call("POST", "/v1/auth/code", { body: { email, purpose: "sign_in" } }), 202, `the code for ${email}`);
      const code = (await a.rig.ports.sender.sent()).filter((s) => s.to.toLowerCase() === email).at(-1)?.code;
      expect(code, "the code is in the local sink").toMatch(/^\d{6}$/);
      const opened = await a.rig.call("POST", "/v1/auth/session", { body: { email, code } });
      expect([[401, "signed_out"], [403, "not_allowed"]], `${draft ? "a draft" : "an expired invite"} opens a session: ${opened.text.slice(0, 160)}`).toContainEqual(signedOut(opened));
      expect(a.rig.sql(`SELECT status FROM person WHERE id = '${p}'`)[0]?.[0], "and it stays as it was").toBe(draft ? "draft" : "invite_expired");
    }
  });

  it("SEC-48 a rotated or deleted invite link is gone (404), and an email already joined answers conflict", T, async () => {
    const made = await a.ok<{ id: string; token: string }>("marc", "POST", "/v1/invite-links", { roleId: a.roleId("Employee") }, 201);
    const email = freshEmail("joiner");
    expectStatus(await a.rig.call("POST", `/v1/join/${made.token}`, { body: { email, name: "Joe Joiner" } }), 200, "joining once");
    expectRefused(await a.rig.call("POST", `/v1/join/${made.token}`, { body: { email, name: "Joe Joiner" } }), ["conflict"], "the same email again");
    const rotated = await a.ok<{ id: string; token: string }>("marc", "POST", `/v1/invite-links/${made.id}/rotate`, {});
    expect((await a.rig.call("POST", `/v1/join/${made.token}`, { body: { email: freshEmail("late"), name: "Late" } })).status, "the rotated token").toBe(404);
    await a.ok("marc", "DELETE", `/v1/invite-links/${rotated.id}`);
    expect((await a.rig.call("POST", `/v1/join/${rotated.token}`, { body: { email: freshEmail("later"), name: "Later" } })).status, "the deleted link").toBe(404);
    expect(a.rig.sql(`SELECT status FROM person WHERE id = '${MARC}'`)[0]?.[0]).toBe("active");
  });
});
