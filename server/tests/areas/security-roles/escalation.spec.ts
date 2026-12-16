import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectRefused, expectStatus, freshEmail, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { AURORE, CAMILLE, NO_DB, SOFIA, errorOf, startRolesRig } from "./roles-rig.js";
import type { RolesRig } from "./roles-rig.js";

/**
 * R19, H6 (security-roles.md): nobody gives a role or a right above their own. Camille holds an Employee base role
 * plus a custom "People desk" role (manage_people, manage_roles, manage_scope), so she may change people but holds no
 * read_reports and no approve_bill. Every attempt to lift herself or anyone above that is refused, and her own rights
 * are read again after each attempt (report templates need read_reports: still 403).
 */
const T = { timeout: TEST_TIMEOUT_MS };
let a: RolesRig;
let desk = "";
const reports = async () => (await a.call("camille", "GET", "/v1/report-templates")).status;
/** Each test starts from the same Camille (Employee + People desk), whatever an earlier test did. */
function reset(): void {
  a.rig.sql(`UPDATE person SET base_role_id = '${a.roleId("Employee")}', status = 'active' WHERE id = '${CAMILLE}'`);
  a.rig.sql(`DELETE FROM person_role WHERE person_id = '${CAMILLE}'`);
  a.rig.sql(`INSERT INTO person_role (organisation_id, person_id, role_id, entity_ids) SELECT organisation_id, id, '${desk}', NULL FROM person WHERE id = '${CAMILLE}'`);
  a.rig.sql(`DELETE FROM group_person WHERE person_id = '${CAMILLE}'`);
}

beforeAll(async () => {
  if (NO_DB) return;
  a = await startRolesRig("secescal", ["marc", "camille", "sofia"]);
  await a.ok("marc", "GET", "/v1/roles");
  desk = (await a.ok<{ id: string }>("marc", "POST", "/v1/roles", { name: "People desk", actions: ["read", "read_people", "manage_people", "manage_roles", "manage_scope"] }, 201)).id;
  await a.ok("marc", "PATCH", `/v1/people/${CAMILLE}`, { baseRoleId: a.roleId("Employee"), addOns: [{ roleId: desk, entityIds: null }] });
}, RIG_TIMEOUT_MS);
afterAll(async () => void (await a?.rig.close()), RIG_TIMEOUT_MS);

describe.skipIf(NO_DB)("R19 no escalation", () => {
  it("H6 Camille cannot give herself Member (it holds rights she lacks); she may give Sofia Employee (all hers)", T, async () => {
    reset();
    expect(await reports(), "Camille as she is: no read_reports").toBe(403);
    const lift = await a.call("camille", "PATCH", `/v1/people/${CAMILLE}`, { baseRoleId: a.roleId("Member") });
    expectRefused(lift, ["not_allowed"], "Camille gives herself Member");
    expect(errorOf(lift).message).toMatch(/you do not hold/);
    expect(await reports(), "and she still holds no read_reports").toBe(403);
    expectStatus(await a.call("camille", "PATCH", `/v1/people/${SOFIA}`, { baseRoleId: a.roleId("Employee") }), 200, "Camille gives Sofia Employee");
  });

  it("H6 clearing a base role is refused: it would hand version 1's member rights with no check", T, async () => {
    reset();
    expectRefused(await a.call("camille", "PATCH", `/v1/people/${CAMILLE}`, { baseRoleId: null }), ["invalid"], "Camille clears her own base role");
    expect(a.rig.sql(`SELECT base_role_id FROM person WHERE id = '${CAMILLE}'`)[0]?.[0], "her base role stays").toBe(a.roleId("Employee"));
    expect(await reports(), "no read_reports through version 1").toBe(403);
    expectRefused(await a.call("marc", "PATCH", `/v1/people/${SOFIA}`, { baseRoleId: null }), ["invalid"], "nor by the finance lead");
  });

  it("R19 only an owner or an admin gives admin", T, async () => {
    reset();
    const r = await a.call("camille", "PATCH", `/v1/people/${SOFIA}`, { baseRoleId: a.roleId("Admin") });
    expectRefused(r, ["not_allowed"], "Camille gives Sofia Admin");
    expect(errorOf(r).message).toMatch(/only an owner or an admin gives admin/);
  });

  it("R3 + R19 joining a group is a grant: Camille cannot add herself to a group holding Member", T, async () => {
    reset();
    const group = await a.ok<{ id: string }>("marc", "POST", "/v1/groups", { name: "Approvers", roles: [a.roleId("Member")] }, 201);
    expectRefused(await a.call("camille", "PATCH", `/v1/groups/${group.id}`, { members: [CAMILLE] }), ["not_allowed"], "Camille joins Approvers");
    expect(a.rig.sql(`SELECT count(*) FROM group_person WHERE group_id = '${group.id}'`)[0]?.[0], "nobody was added").toBe("0");
    expect(await reports(), "still no read_reports").toBe(403);
  });

  it("R19 Camille, who sees Aurore only, cannot give Sofia every entity; the finance lead, who sees all, can", T, async () => {
    reset();
    const r = await a.call("camille", "PUT", `/v1/people/${SOFIA}/scope`, { entityIds: null });
    expectRefused(r, ["not_allowed"], "Camille gives Sofia the whole organisation");
    expect(errorOf(r).message).toMatch(/every entity yourself/);
    expect(a.rig.sql(`SELECT whole_organisation FROM person WHERE id = '${SOFIA}'`)[0]?.[0]).toBe("f");
    expectStatus(await a.call("marc", "PUT", `/v1/people/${SOFIA}/scope`, { entityIds: null }), 200, "Marc gives Sofia the whole organisation");
  });

  it("R19 editing a role runs the grant check: Camille cannot add approve_bill to People desk, the role she holds", T, async () => {
    reset();
    const lift = await a.call("camille", "PATCH", `/v1/roles/${desk}`, { actions: ["read", "read_people", "manage_people", "manage_roles", "manage_scope", "approve_bill"] });
    expectRefused(lift, ["not_allowed"], "Camille adds approve_bill to her own role");
    expect(errorOf(lift).message).toMatch(/you do not hold approve_bill/);
    expect(a.rig.sql(`SELECT 'approve_bill' = ANY(actions) FROM role WHERE id = '${desk}'`)[0]?.[0], "the role is unchanged").toBe("f");
    expectRefused(await a.call("camille", "PATCH", `/v1/roles/${a.roleId("Employee")}`, { actions: ["read", "read_reports"] }), ["not_allowed"], "nor read_reports to Employee, her base");
    expect(await reports(), "her rights did not move").toBe(403);
    expectStatus(await a.call("camille", "PATCH", `/v1/roles/${desk}`, { actions: ["read", "read_people", "manage_people", "manage_roles", "manage_scope", "submit_expense"] }), 200, "an action she holds (Employee's) may be added");
  });

  it("R19 an invite gives only what Camille holds: not Member, not 'no base role' (version 1's member rights), not every entity", T, async () => {
    reset();
    const second = freshEmail("camille-second");
    const tries: Array<[string, Record<string, unknown>]> = [
      ["Member", { baseRoleId: a.roleId("Member"), entityIds: [AURORE] }],
      ["no base role", { entityIds: [AURORE] }],
      ["every entity", { baseRoleId: a.roleId("Employee") }],
    ];
    for (const [what, body] of tries) {
      const r = await a.call("camille", "POST", "/v1/people/bulk", { people: [{ name: "Camille Second", email: second, ...body }] });
      expectRefused(r, ["not_allowed"], `Camille invites her second address with ${what}`);
    }
    expect(a.rig.sql(`SELECT count(*) FROM person WHERE email = '${second}'`)[0]?.[0], "nobody was invited").toBe("0");
    expectStatus(await a.call("camille", "POST", "/v1/people/bulk", { people: [{ name: "Camille Second", email: second, baseRoleId: a.roleId("Employee"), entityIds: [AURORE] }] }), 201, "an Employee of Aurore: all hers");
  });

  it("R19 an invite link gives only what Camille holds: not Member, not 'no role', not every entity", T, async () => {
    reset();
    for (const [what, body] of [["Member", { roleId: a.roleId("Member"), entityIds: [AURORE] }], ["no role", { entityIds: [AURORE] }], ["every entity", { roleId: a.roleId("Employee") }]] as const) {
      expectRefused(await a.call("camille", "POST", "/v1/invite-links", body), ["not_allowed"], `Camille makes a link with ${what}`);
    }
    expect(a.rig.sql(`SELECT count(*) FROM invite_link WHERE created_by = '${CAMILLE}'`)[0]?.[0], "no link of hers").toBe("0");
    expectStatus(await a.call("camille", "POST", "/v1/invite-links", { roleId: a.roleId("Employee"), entityIds: [AURORE] }), 201, "an Employee link for Aurore");
  });

  it("R19 rotating a link issues its grant again: Camille cannot rotate Marc's Member link", T, async () => {
    reset();
    const marcs = await a.ok<{ id: string }>("marc", "POST", "/v1/invite-links", { roleId: a.roleId("Member"), entityIds: [AURORE] }, 201);
    expectRefused(await a.call("camille", "POST", `/v1/invite-links/${marcs.id}/rotate`, {}), ["not_allowed"], "Camille rotates Marc's Member link");
    expect(a.rig.sql(`SELECT state FROM invite_link WHERE id = '${marcs.id}'`)[0]?.[0], "Marc's link stays active").toBe("active");
  });
});
