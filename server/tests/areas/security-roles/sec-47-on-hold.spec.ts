import { V2 } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requireCallStatus, requireRight } from "../../../src/core/access.js";
import type { Session } from "../../../src/ports/context.js";
import { expectRefused, expectStatus, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, freshEmail } from "../../high-risk/rig.js";
import { NO_DB, LUMEN, MARC, SOFIA, errorOf, startRolesRig } from "./roles-rig.js";
import type { RolesRig } from "./roles-rig.js";

/**
 * SEC-47 (security-roles.md R8): "An on_hold person can sign in and read, and every write answers not_allowed".
 * The METHOD decides what a write is (core/hooks.ts passes it to requireRight), never the action's name: the action
 * `read` is also on writes (createView, deleteView here; startConversation, giveFeedback, revokeAiTool in the table).
 */
const T = { timeout: TEST_TIMEOUT_MS };
let a: RolesRig;
let view = "";
let movement = "";

beforeAll(async () => {
  if (NO_DB) return;
  a = await startRolesRig("seconhold", ["marc", "sofia"]);
  movement = a.rig.sql(`SELECT id FROM movement WHERE entity_id = '${LUMEN}' ORDER BY id LIMIT 1`)[0]?.[0] ?? "";
  // While active, Sofia saves a view (POST /v1/views, action read): the DELETE below then has a record of hers.
  const made = await a.call("sofia", "POST", "/v1/views", { tableKey: "bills", name: "Sofia, to pay", filters: [{ field: "stage", op: "is", value: "to_pay" }], isDefault: false });
  expectStatus(made, 201, "active Sofia saves a view");
  view = (made.body as { id: string }).id;
  expect((await a.ok<{ state: string }>("marc", "PATCH", `/v1/people/${SOFIA}`, { state: "on_hold" })).state).toBe("on_hold");
}, RIG_TIMEOUT_MS);
afterAll(async () => void (await a?.rig.close()), RIG_TIMEOUT_MS);

describe.skipIf(NO_DB)("SEC-47 a person on hold", () => {
  it("SEC-47 signs in and reads: a version 1 route and a version 2 route answer 200", T, async () => {
    expect(await a.signInAs("sofia-again", "sofia@centres-example.test"), "she signs in").toBe(SOFIA);
    expect((await a.ok<{ person: { state: string } }>("sofia-again", "GET", "/v1/me/security")).person.state).toBe("on_hold");
    expectStatus(await a.call("sofia-again", "GET", `/v1/movements/${movement}`), 200, "version 1 getMovement (GET, action read)");
    expectStatus(await a.call("sofia-again", "GET", "/v1/views?tableKey=bills"), 200, "version 2 listViews (GET, action read)");
    expectStatus(await a.call("sofia-again", "GET", "/v1/intake-addresses"), 200, "version 2 listIntakeAddresses (GET, action read)");
  });

  it("SEC-47 every write answers not_allowed, a POST and a DELETE whose action is read included", T, async () => {
    const bill = a.rig.sql(`SELECT id FROM bill WHERE entity_id = '${LUMEN}' ORDER BY id LIMIT 1`)[0]?.[0] ?? "";
    for (const [method, url, body] of [
      ["POST", "/v1/views", { tableKey: "bills", name: "On hold", filters: [], isDefault: false }],
      ["PATCH", `/v1/views/${view}`, { name: "Renamed on hold" }],
      ["POST", "/v1/oauth/authorize", { clientId: "x" }],
      ["DELETE", `/v1/views/${view}`, undefined],
      ["POST", "/v1/excel/formula", { formula: "=1+1" }],
      ["POST", `/v1/bills/${bill}/approve`, { warningsShown: [] }],
      ["PUT", `/v1/entities/${LUMEN}/rules`, { remindEveryDays: 3 }],
      ["POST", "/v1/people/bulk", { people: [{ name: "X", email: freshEmail("x") }] }],
    ] as const) {
      const r = await a.call("sofia", method, url, body);
      expectRefused(r, ["not_allowed"], `on hold: ${method} ${url}`);
      expect(errorOf(r).message, `${method} ${url} is refused for the state`).toContain("not active");
    }
    expect(a.rig.sql(`SELECT count(*) FROM saved_view WHERE id = '${view}' AND name = 'Sofia, to pay'`)[0]?.[0], "her view is still there, its name unchanged").toBe("1");
    expectRefused(await a.call("marc", "PATCH", `/v1/people/${MARC}`, { state: "on_hold" }), ["not_allowed"], "R8: nobody puts themself on hold");
  });

  it("SEC-47 a person on hold may still sign out (DELETE /v1/auth/session ends her own session)", T, async () => {
    await a.signInAs("sofia-out", "sofia@centres-example.test");
    const out = await a.call("sofia-out", "DELETE", "/v1/auth/session");
    expect(out.status, `on hold, signing out: ${out.text.slice(0, 200)}`).toBeLessThan(300);
    expect((await a.call("sofia-out", "GET", "/v1/me/security")).status, "the session is gone").toBe(401);
  });

  it("SEC-47 back to active, the same POST passes", T, async () => {
    await a.ok("marc", "PATCH", `/v1/people/${SOFIA}`, { state: "active" });
    expectStatus(await a.call("sofia", "DELETE", `/v1/views/${view}`), 200, "active Sofia deletes her view");
  });
});

describe("SEC-47 the status rule, without a database", () => {
  it("SEC-47 (no database) the right check refuses the table's writes whose action is read: startConversation, giveFeedback, revokeAiTool", () => {
    const session: Session = { personId: SOFIA, organisationId: "org_demo00001", access: { role: "member", scope: { kind: "organisation" } }, loneMode: false, entityIds: [] };
    for (const op of ["startConversation", "giveFeedback", "revokeAiTool"]) {
      const row = V2.V2_ROUTES.find((r) => r.operationId === op);
      expect(row?.action, `${op} carries the action read`).toBe("read");
      const write = row?.method !== "GET";
      expect(() => requireRight(session, "on_hold" as never, "read", { write }), `${row?.method} ${row?.path} on hold`).toThrow(/not active/);
    }
    expect(() => requireRight(session, "on_hold" as never, "read", { write: false }), "the same action on a GET").not.toThrow();
    expect(() => requireRight(session, "on_hold" as never, "read"), "no call facts: refused").toThrow(/not active/);
    expect(() => requireRight(session, "invited", "read", { write: false }), "an invited person reads nothing").toThrow(/not active/);
    expect(() => requireCallStatus(session, "on_hold" as never, { write: true, operationId: "giveConsent" }), "a write with no action").toThrow(/not active/);
    expect(() => requireCallStatus(session, "on_hold" as never, { write: false, operationId: "getMe" }), "a read with no action").not.toThrow();
    expect(() => requireCallStatus(session, "on_hold" as never, { write: true, operationId: "signOut" }), "signing out").not.toThrow();
  });
});
