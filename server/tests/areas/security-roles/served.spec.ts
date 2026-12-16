import { V2 } from "@tramp/contracts";
import { recordStepUp } from "../../../src/areas/security-sign-in/step-up.js";
import { openDatabase } from "../../../src/core/database.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { z } from "zod";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, freshEmail } from "../../high-risk/rig.js";
import { AURORE, CAMILLE, NO_DB, LUMEN, MARC, SOFIA, startRolesRig } from "./roles-rig.js";
import type { RolesRig } from "./roles-rig.js";

/**
 * Done-when 2 of the brief: every request of this part (51 rows) answers on the served service (no 501 left) with the status of
 * the route table and, where the contract has the record, its shape. Drives all 50 rows of route-table.ts whose file
 * is v2-security-roles, in an order where each one has the records it needs, and counts them against the table.
 */
const T = { timeout: TEST_TIMEOUT_MS * 2 };
const R = V2.Stores.STORE_RECORDS;
const S = { PersonField: R.person_field, InviteLink: R.invite_link, ActsFor: R.acts_for, SyncIssue: R.sync_issue, OrganisationClosure: R.organisation_closure };
const MINE = V2.V2_ROUTES.filter((r) => r.file === "v2-security-roles");
let a: RolesRig;
const driven = new Map<string, number>();

async function drive(method: string, path: string, url: string, body?: unknown, shape?: z.ZodType, at?: (b: never) => unknown): Promise<Record<string, unknown>> {
  const row = MINE.find((r) => r.method === method && r.path === path);
  expect(row, `${method} ${path} is a row of the table`).toBeDefined();
  const r = await a.call("marc", method, url, body);
  driven.set(`${method} ${path}`, r.status);
  expect(r.status, `${method} ${url}: ${r.text.slice(0, 300)}`).toBe(row?.status);
  if (shape !== undefined) {
    const value = at === undefined ? r.body : at(r.body as never);
    for (const v of Array.isArray(value) ? value : [value]) expect(shape.safeParse(v).error?.issues ?? [], `${method} ${path} answers the contract's record`).toEqual([]);
  }
  return r.body as Record<string, unknown>;
}

beforeAll(async () => {
  if (NO_DB) return;
  a = await startRolesRig("secserved", ["marc"]);
}, RIG_TIMEOUT_MS);
afterAll(async () => void (await a?.rig.close()), RIG_TIMEOUT_MS);

describe.skipIf(NO_DB)("every request of security-roles answers on the served service", () => {
  it("the 51 requests answer the table's status and the contract's records", T, async () => {
    const id = (b: Record<string, unknown>): string => String(b.id);
    await drive("GET", "/v1/me/security", "/v1/me/security");
    await drive("GET", "/v1/roles", "/v1/roles", undefined, V2.Role, (b: { roles: unknown[] }) => b.roles);
    const role = id(await drive("POST", "/v1/roles", "/v1/roles", { name: "Served role", actions: ["read", "read_people"] }, V2.Role));
    await drive("GET", "/v1/roles/{roleId}", `/v1/roles/${role}`, undefined, V2.Role);
    await drive("PATCH", "/v1/roles/{roleId}", `/v1/roles/${role}`, { description: "for the served check" }, V2.Role);
    const dep = id(await drive("POST", "/v1/departments", "/v1/departments", { name: "Served operations" }, V2.Department));
    await drive("GET", "/v1/departments", "/v1/departments", undefined, V2.Department, (b: { departments: unknown[] }) => b.departments);
    await drive("GET", "/v1/departments/{id}", `/v1/departments/${dep}`, undefined, V2.Department);
    await drive("PATCH", "/v1/departments/{id}", `/v1/departments/${dep}`, { costCentreCode: "CC-OPS" }, V2.Department);
    await drive("POST", "/v1/departments/{id}/archive", `/v1/departments/${dep}/archive`, {}, V2.Department);
    const loc = id(await drive("POST", "/v1/locations", "/v1/locations", { name: "Served Lumen desk", entityId: LUMEN }, V2.Location));
    await drive("GET", "/v1/locations", `/v1/locations?entityId=${LUMEN}`, undefined, V2.Location, (b: { locations: unknown[] }) => b.locations);
    await drive("GET", "/v1/locations/{id}", `/v1/locations/${loc}`, undefined, V2.Location);
    await drive("PATCH", "/v1/locations/{id}", `/v1/locations/${loc}`, { name: "Served Lumen desk 2" }, V2.Location);
    const group = id(await drive("POST", "/v1/groups", "/v1/groups", { name: "Served team", members: [SOFIA], roles: [role] }));
    await drive("GET", "/v1/groups", "/v1/groups");
    await drive("PATCH", "/v1/groups/{groupId}", `/v1/groups/${group}`, { name: "Served people" });
    const field = id(await drive("POST", "/v1/person-fields", "/v1/person-fields", { name: "Served badge", kind: "text" }, S.PersonField));
    await drive("GET", "/v1/person-fields", "/v1/person-fields", undefined, S.PersonField, (b: { fields: unknown[] }) => b.fields);
    await drive("PATCH", "/v1/person-fields/{id}", `/v1/person-fields/${field}`, { description: "badge number" }, S.PersonField);
    await drive("POST", "/v1/person-fields/import", "/v1/person-fields/import", { csv: "name,kind,choices\nServed shirt,choice,S|M|L" }, S.PersonField, (b: { fields: unknown[] }) => b.fields);
    await drive("DELETE", "/v1/person-fields/{id}", `/v1/person-fields/${field}`);
    const link = S.InviteLink.omit({ tokenSha256: true });
    const employee = a.roleId("Employee");
    const made = await drive("POST", "/v1/invite-links", "/v1/invite-links", { roleId: employee, entityIds: [AURORE] }, link, (b: { link: unknown }) => b.link);
    await drive("GET", "/v1/invite-links", "/v1/invite-links", undefined, link, (b: { links: unknown[] }) => b.links);
    const rotated = await drive("POST", "/v1/invite-links/{id}/rotate", `/v1/invite-links/${id(made)}/rotate`, {}, link, (b: { link: unknown }) => b.link);
    const token = String(rotated.token);
    expect((await a.rig.call("GET", `/v1/join/${String(made.token)}`)).status, "the old token stops at once").toBe(404);
    await drive("GET", "/v1/join/{token}", `/v1/join/${token}`);
    await drive("POST", "/v1/join/{token}", `/v1/join/${token}`, { email: freshEmail("joiner"), name: "Joe Joiner" });
    await drive("DELETE", "/v1/invite-links/{id}", `/v1/invite-links/${id(rotated)}`, undefined, link);
    driven.set("GET /v1/connections/return/{provider}", (await a.rig.call("GET", "/v1/connections/return/hr?state=x&code=y")).status);
    expect(driven.get("GET /v1/connections/return/{provider}"), "no consent was started: not_found, open route").toBe(404);
    const person = id(((await drive("POST", "/v1/people/bulk", "/v1/people/bulk", { people: [{ name: "Paul Served", email: freshEmail("paul") }] })).people as Array<{ id: string }>)[0] ?? { id: "" });
    await drive("GET", "/v1/people/{personId}", `/v1/people/${person}`);
    await drive("PATCH", "/v1/people/{personId}", `/v1/people/${person}`, { departmentId: dep, locationId: loc, endsOn: "2027-06-30" });
    await drive("POST", "/v1/people/{personId}/invite", `/v1/people/${person}/invite`, { action: "send_now" });
    await drive("POST", "/v1/people/{personId}/preview", `/v1/people/${person}/preview`, {});
    await drive("PUT", "/v1/people/{personId}/scope", `/v1/people/${person}/scope`, { entityIds: [AURORE] });
    // SEC-17: the reset needs this session's fresh step-up (svc-security-sign-in's proof, recorded as its route would).
    const db = openDatabase(a.rig.env, (m) => console.error(m));
    if (db === null) throw new Error("no database");
    const marcsOrg = a.rig.sql(`SELECT organisation_id FROM person WHERE id = '${MARC}'`)[0]?.[0] ?? "";
    await recordStepUp(db, { sessionToken: a.tokens.marc ?? "", organisationId: marcsOrg, personId: MARC, where: { ip: "127.0.0.1", device: "test", deviceHash: null }, now: a.rig.ports.clock.now() }).finally(() => db.close());
    await drive("POST", "/v1/people/{personId}/second-step/reset", `/v1/people/${person}/second-step/reset`, {});
    await drive("POST", "/v1/people/{personId}/acts-for", `/v1/people/${person}/acts-for`, { forPersonId: CAMILLE }, S.ActsFor);
    await drive("GET", "/v1/people/{personId}/acts-for", `/v1/people/${person}/acts-for`, undefined, S.ActsFor, (b: { actsFor: unknown[] }) => b.actsFor);
    await drive("DELETE", "/v1/people/{personId}/acts-for/{forPersonId}", `/v1/people/${person}/acts-for/${CAMILLE}`);
    await drive("GET", "/v1/entities/{entityId}/people", `/v1/entities/${AURORE}/people`);
    await drive("GET", "/v1/people/import/template", "/v1/people/import/template");
    const drafts = (await drive("POST", "/v1/people/import", "/v1/people/import", { csv: `name,email,baseRoleId,externalFirm\nDora Draft,${freshEmail("dora")},,` })).people as Array<{ id: string; state: string }>;
    expect(drafts[0]?.state).toBe("draft");
    await drive("POST", "/v1/people/publish", "/v1/people/publish", { personIds: [drafts[0]?.id] });
    const off = await drive("POST", "/v1/people/deactivate", "/v1/people/deactivate", { personIds: [SOFIA], handOver: "manager" });
    expect((off.people as Array<{ state: string }>)[0]?.state, "R8: deactivated, Sofia is inactive").toBe("inactive");
    const back = await drive("POST", "/v1/people/reactivate", "/v1/people/reactivate", { personIds: [SOFIA] });
    expect((back.people as Array<{ state: string }>)[0]?.state, "R8: reactivated, Sofia is active again").toBe("active");
    const org = a.rig.sql(`SELECT organisation_id FROM person WHERE id = '${MARC}'`)[0]?.[0] ?? "";
    a.rig.sql(`INSERT INTO sync_issue (id, organisation_id, person_id, cause, opened_at) VALUES ('psi_served0001', '${org}', '${person}', 'ended_in_hr', now())`);
    await drive("GET", "/v1/provisioning/issues", "/v1/provisioning/issues", undefined, S.SyncIssue, (b: { issues: unknown[] }) => b.issues);
    await drive("POST", "/v1/provisioning/ended/{personId}/decision", `/v1/provisioning/ended/${person}/decision`, { decision: "keep" });
    await drive("POST", "/v1/organisation/closure", "/v1/organisation/closure", {}, S.OrganisationClosure);
    await drive("DELETE", "/v1/groups/{groupId}", `/v1/groups/${group}`);
    await drive("DELETE", "/v1/roles/{roleId}", `/v1/roles/${role}`);
    a.rig.sql(`UPDATE person SET owner = true, base_role_id = '${a.roleId("Owner")}' WHERE id = '${MARC}'`);
    a.rig.sql(`UPDATE person SET base_role_id = '${a.roleId("Admin")}' WHERE id = '${CAMILLE}'`);
    await drive("POST", "/v1/organisation/owner", "/v1/organisation/owner", { personId: CAMILLE });
    expect(MINE.map((r) => `${r.method} ${r.path}`).filter((k) => !driven.has(k)), "every row was driven").toEqual([]);
    expect([...driven].filter(([, s]) => s === 501), "no 501 left").toEqual([]);
  });
});
