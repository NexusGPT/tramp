import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectRefused, expectStatus, freshEmail, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import type { Answer } from "../../high-risk/rig.js";
import { CAMILLE, NO_DB, MARC, SOFIA, startRolesRig } from "./roles-rig.js";
import type { RolesRig } from "./roles-rig.js";

/**
 * Ids of ANOTHER organisation sent in a body answer 404 not_found with the same body as a missing id, never `invalid`,
 * and nothing is written (security-roles.md H-rows on scope; core/scope.ts checks only its own keys). Also R15/H7:
 * a preview never targets an admin; H19: an invite link never gives admin.
 */
const T = { timeout: TEST_TIMEOUT_MS };
let a: RolesRig;
let otherRole = "";
let otherPerson = "";
let otherToken = "";
let otherDraft = "";
const otherOf: Record<"department" | "location" | "link", string> = { department: "", location: "", link: "" };
let missing: Answer;

beforeAll(async () => {
  if (NO_DB) return;
  a = await startRolesRig("secother", ["marc"]);
  await a.ok("marc", "GET", "/v1/roles");
  const other = await a.rig.signUp({ email: freshEmail("olga"), personName: "Olga Other", organisationName: "Other Org", firstEntityName: "Other Co" });
  expectStatus(await a.rig.call("GET", "/v1/roles", { token: other.token }), 200, "the other organisation's built-in roles");
  otherRole = a.rig.sql(`SELECT id FROM role WHERE organisation_id = '${other.me.organisation.id}' AND built_in = 'member'`)[0]?.[0] ?? "";
  otherPerson = other.personId;
  otherToken = other.token;
  // Records of the other organisation, made by its own finance lead through the same requests.
  const as = async (method: string, url: string, body: unknown) => (await a.rig.call(method, url, { token: otherToken, body })).body as { id: string; people?: Array<{ id: string }> };
  otherOf.department = (await as("POST", "/v1/departments", { name: "Their department" })).id;
  otherOf.location = (await as("POST", "/v1/locations", { name: "Their site", entityId: other.me.entitiesInScope[0]?.id })).id;
  otherOf.link = (await as("POST", "/v1/invite-links", {})).id;
  otherDraft = (await as("POST", "/v1/people/bulk", { people: [{ name: "Their Draft", email: freshEmail("theirdraft"), draft: true }] })).people?.[0]?.id ?? "";
  missing = await a.call("marc", "PATCH", `/v1/people/${SOFIA}`, { baseRoleId: "rol_doesnotexist0001" });
}, RIG_TIMEOUT_MS);
afterAll(async () => void (await a?.rig.close()), RIG_TIMEOUT_MS);

function expectLikeMissing(r: Answer, what: string): void {
  expect([r.status, r.text], `${what}: answered like a missing id`).toEqual([404, missing.text]);
}

describe.skipIf(NO_DB)("another organisation's ids", () => {
  it("a role, a manager, a person, a group member or a link preset of another organisation answers 404 like a missing id; nothing is written", T, async () => {
    expect([missing.status, otherRole], "a missing role id answers 404; the other organisation has its Member role").toEqual([404, expect.stringMatching(/^rol_/)]);
    expectLikeMissing(await a.call("marc", "PATCH", `/v1/people/${SOFIA}`, { baseRoleId: otherRole }), "PATCH baseRoleId");
    expectLikeMissing(await a.call("marc", "PATCH", `/v1/people/${SOFIA}`, { addOns: [{ roleId: otherRole, entityIds: null }] }), "PATCH addOns");
    expectLikeMissing(await a.call("marc", "PATCH", `/v1/people/${SOFIA}`, { reportsTo: otherPerson }), "PATCH reportsTo");
    expect(a.rig.sql(`SELECT coalesce(base_role_id, '-'), coalesce(reports_to, '-') FROM person WHERE id = '${SOFIA}'`)[0], "Sofia unchanged").toEqual(["-", "-"]);
    expectLikeMissing(await a.call("marc", "POST", "/v1/people/deactivate", { personIds: [otherPerson], handOver: "manager" }), "deactivate");
    expect(a.rig.sql(`SELECT status FROM person WHERE id = '${otherPerson}'`)[0]?.[0], "Olga is still active").toBe("active");
    const fresh = freshEmail("newbie");
    expectLikeMissing(await a.call("marc", "POST", "/v1/people/bulk", { people: [{ name: "New Bie", email: fresh, reportsTo: otherPerson }] }), "invite reportsTo");
    expect(a.rig.sql(`SELECT count(*) FROM person WHERE email = '${fresh}'`)[0]?.[0], "nobody invited").toBe("0");
    expectLikeMissing(await a.call("marc", "POST", "/v1/invite-links", { roleId: otherRole }), "invite link roleId");
    expectLikeMissing(await a.call("marc", "POST", "/v1/invite-links", { reportsTo: otherPerson }), "invite link reportsTo");
    expectLikeMissing(await a.call("marc", "POST", "/v1/groups", { name: "Mixed", members: [otherPerson] }), "group member");
    expectLikeMissing(await a.call("marc", "POST", `/v1/people/${SOFIA}/acts-for`, { forPersonId: otherPerson }), "acts-for");
  });

  it("H19 an invite link with the Admin role answers invalid, even made by an admin; with Employee it is made", T, async () => {
    // Marc as a version 2 Admin: the grant check lets an admin give admin, so only the H19 rule refuses the link.
    a.rig.sql(`UPDATE person SET base_role_id = '${a.roleId("Admin")}' WHERE id = '${MARC}'`);
    expectRefused(await a.call("marc", "POST", "/v1/invite-links", { roleId: a.roleId("Admin") }), ["invalid"], "an Admin invite link");
    expectRefused(await a.call("marc", "POST", "/v1/invite-links", { roleId: a.roleId("Owner") }), ["invalid", "not_allowed"], "an Owner invite link");
    expectStatus(await a.call("marc", "POST", "/v1/invite-links", { roleId: a.roleId("Employee") }), 201, "an Employee invite link");
  });

  it("R15, H7 a preview of an admin is refused; a preview of a member answers", T, async () => {
    a.rig.sql(`UPDATE person SET base_role_id = '${a.roleId("Admin")}' WHERE id = '${CAMILLE}'`);
    expectRefused(await a.call("marc", "POST", `/v1/people/${CAMILLE}/preview`, {}), ["not_allowed"], "previewing an admin");
    expectStatus(await a.call("marc", "POST", `/v1/people/${SOFIA}/preview`, {}), 200, "previewing Sofia");
  });

  it("a department, location, group role, draft or hand-over person of another organisation answers 404 like a missing id", T, async () => {
    expect([otherOf.department, otherOf.location, otherDraft], "the other organisation's records exist").toEqual([expect.stringMatching(/^dep_/), expect.stringMatching(/^loc_/), expect.stringMatching(/^per_/)]);
    expectLikeMissing(await a.call("marc", "PATCH", `/v1/people/${SOFIA}`, { departmentId: otherOf.department }), "PATCH departmentId");
    expectLikeMissing(await a.call("marc", "PATCH", `/v1/people/${SOFIA}`, { locationId: otherOf.location }), "PATCH locationId");
    expect(a.rig.sql(`SELECT coalesce(department_id, '-'), coalesce(location_id, '-') FROM person WHERE id = '${SOFIA}'`)[0], "Sofia unchanged").toEqual(["-", "-"]);
    expectLikeMissing(await a.call("marc", "POST", "/v1/invite-links", { departmentId: otherOf.department }), "invite link departmentId");
    expectLikeMissing(await a.call("marc", "POST", "/v1/invite-links", { locationId: otherOf.location }), "invite link locationId");
    expectLikeMissing(await a.call("marc", "POST", "/v1/groups", { name: "Borrowed role", roles: [otherRole] }), "group role");
    expectLikeMissing(await a.call("marc", "POST", "/v1/people/publish", { personIds: [otherDraft] }), "publish");
    expect(a.rig.sql(`SELECT status FROM person WHERE id = '${otherDraft}'`)[0]?.[0], "their draft stays a draft").toBe("draft");
    expectLikeMissing(await a.call("marc", "POST", "/v1/people/deactivate", { personIds: [SOFIA], handOver: otherPerson }), "handOver");
    expect(a.rig.sql(`SELECT status FROM person WHERE id = '${SOFIA}'`)[0]?.[0], "Sofia stays active").toBe("active");
  });

  it("an invite link of another organisation in the PATH answers 404 like a missing one, and stays as it was", T, async () => {
    const gone = await a.call("marc", "DELETE", "/v1/invite-links/invk_doesnotexist01");
    expect(gone.status).toBe(404);
    for (const [method, url] of [["DELETE", `/v1/invite-links/${otherOf.link}`], ["POST", `/v1/invite-links/${otherOf.link}/rotate`]] as const) {
      const r = await a.call("marc", method, url, method === "POST" ? {} : undefined);
      expect([r.status, r.text], `${method} ${url}`).toEqual([404, gone.text]);
    }
    expect(a.rig.sql(`SELECT state FROM invite_link WHERE id = '${otherOf.link}'`)[0]?.[0], "their link is still active").toBe("active");
  });
});
