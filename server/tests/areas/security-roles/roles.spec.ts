import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectRefused, expectStatus, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { V2 } from "@tramp/contracts";
import { ACCOUNTANT, AURORE, CAMILLE, COBALT, NO_DB, DELVAUX, LUMEN, SOFIA, errorOf, startRolesRig } from "./roles-rig.js";
import type { RolesRig } from "./roles-rig.js";

/**
 * security-roles.md section 3, roles (SEC-27, SEC-32, SEC-37, SEC-39), on the real service, the demo seed and the
 * real person columns of migration 0004. High-risk: roles decide who sees whose data. Each test pairs
 * the refusal with the same call passing once the one variable changes, so it fails if the refusal has another cause.
 */
const T = { timeout: TEST_TIMEOUT_MS };
interface Role { id: string; name: string; builtIn: string | null; kind: string; actions: string[]; scopable: boolean }
interface Person { id: string; name: string; state: string; entityIds: string[] | null; actions: string[] | null; label: string | null }
const NADIA = "nadia.peeters@fiduciaire-meuse.example";
let a: RolesRig;
let nadia = "";
let bookkeeper = "";

beforeAll(async () => {
  if (NO_DB) return;
  a = await startRolesRig("secroles", ["marc", "camille", "sofia", "accountant"]);
  await a.ok("marc", "GET", "/v1/roles");
  const created = await a.ok<Role>("marc", "POST", "/v1/roles", { name: "Centre bookkeeper", actions: ["read", "read_coding", "edit_coding"] }, 201);
  bookkeeper = created.id;
  const invited = await a.ok<{ people: Person[] }>("marc", "POST", "/v1/people/bulk", { people: [{ name: "Nadia Peeters", email: NADIA, preset: "external_firm", externalFirm: "Fiduciaire Meuse" }] }, 201);
  nadia = invited.people[0]?.id ?? "";
}, RIG_TIMEOUT_MS);
afterAll(async () => void (await a?.rig.close()), RIG_TIMEOUT_MS);

describe.skipIf(NO_DB)("Roles on the real service and the demo seed", () => {
  it("SEC-27 an employee calling POST /v1/bills/{billId}/approve gets not_allowed; the same call as a member passes", T, async () => {
    const employee = a.roleId("Employee");
    const roles = (await a.ok<{ roles: Role[] }>("marc", "GET", "/v1/roles")).roles;
    expect(roles.find((r) => r.id === employee)?.actions, "the Employee role is a set of actions without approve_bill").not.toContain("approve_bill");
    const camille = await a.ok<Person>("marc", "PATCH", `/v1/people/${CAMILLE}`, { baseRoleId: employee });
    expect(camille.actions).not.toContain("approve_bill");
    const refused = await a.call("camille", "POST", `/v1/bills/${DELVAUX}/approve`, { warningsShown: ["new_bank_account"] });
    expectRefused(refused, ["not_allowed"], "Camille as an employee approves Delvaux");
    expect(errorOf(refused).message, "the roles policy refused, not version 1's rights").toContain("role policy security-roles");
    await a.ok("marc", "PATCH", `/v1/people/${CAMILLE}`, { baseRoleId: a.roleId("Member") });
    expectStatus(await a.call("camille", "POST", `/v1/bills/${DELVAUX}/approve`, { warningsShown: ["new_bank_account"] }), 200, "Camille as a member approves step 1");
  });

  it("SEC-32 the built-in roles of R4; a view-only admin saving a rule gets not_allowed; an IT admin holds no expense action", T, async () => {
    const roles = (await a.ok<{ roles: Role[] }>("marc", "GET", "/v1/roles")).roles;
    expect(roles.map((r) => r.builtIn).filter((k) => k !== null).sort()).toEqual(
      ["accountant", "accounts_payable", "accounts_receivable", "admin", "assistant", "bookkeeper", "employee", "finance_lead", "guest", "it_admin", "manager", "member", "owner", "view_only_admin"],
    );
    await a.ok("marc", "PATCH", `/v1/people/${ACCOUNTANT}`, { baseRoleId: a.roleId("View-only admin") });
    const refused = await a.call("accountant", "PUT", `/v1/entities/${AURORE}/rules`, { remindEveryDays: 3 });
    expectRefused(refused, ["not_allowed"], "the view-only admin saves a rule");
    expect(errorOf(refused).message).toContain("role policy security-roles");
    expect((await a.ok<{ person: Person }>("accountant", "GET", "/v1/me/security")).person.actions, "and reads").toContain("read");
    expectStatus(await a.call("marc", "PUT", `/v1/entities/${AURORE}/rules`, { remindEveryDays: 3 }), 200, "the finance lead saves the same rule");
    // The expense's own not_found is svc-expenses' scope resolver; what it reads from here is that an IT admin holds no
    // action of the requests on an expense (/v1/expenses...) beyond the fixed `read` of R6.
    const itAdmin = roles.find((r) => r.builtIn === "it_admin");
    const expenseActions = [...new Set(V2.V2_ROUTES.filter((x) => x.path.startsWith("/v1/expenses") && x.action !== null && x.action !== "read").map((x) => x.action))];
    expect(expenseActions.length, "the requests on an expense have actions of their own").toBeGreaterThan(0);
    expect(itAdmin?.actions.filter((x) => expenseActions.includes(x))).toEqual([]);
    expect(roles.find((r) => r.builtIn === "member")?.actions, "a member does hold them").toEqual(expect.arrayContaining(["submit_expense"]));
  });

  it("SEC-39 Nadia, whose custom role covers Aurore and Lumen, opening a Cobalt movement gets not_found, the same body as a missing one", T, async () => {
    await a.ok("marc", "PATCH", `/v1/people/${nadia}`, { baseRoleId: a.roleId("Employee"), addOns: [{ roleId: bookkeeper, entityIds: [AURORE, LUMEN] }] });
    const scoped = await a.ok<Person>("marc", "PUT", `/v1/people/${nadia}/scope`, { entityIds: [AURORE, LUMEN] });
    expect(scoped.entityIds).toEqual([AURORE, LUMEN]);
    await a.signInAs("nadia", NADIA);
    const [cobalt, aurore] = [COBALT, AURORE].map((e) => a.rig.sql(`SELECT id FROM movement WHERE entity_id = '${e}' ORDER BY id LIMIT 1`)[0]?.[0] ?? "");
    expect(cobalt).toMatch(/^mv_/);
    const outside = await a.call("nadia", "GET", `/v1/movements/${cobalt}`);
    const missing = await a.call("nadia", "GET", "/v1/movements/mv_doesnotexist01");
    expect([outside.status, missing.status, outside.text], "a Cobalt movement answers exactly like a missing one").toEqual([404, 404, missing.text]);
    expectStatus(await a.call("nadia", "GET", `/v1/movements/${aurore}`), 200, "Nadia opens an Aurore movement");
    expectStatus(await a.call("marc", "GET", `/v1/movements/${cobalt}`), 200, "the finance lead opens the Cobalt movement");
    expectRefused(await a.call("marc", "PUT", `/v1/people/${ACCOUNTANT}/scope`, { entityIds: [AURORE] }), ["invalid"], "R7: a view-only admin is never limited");
    expectRefused(await a.call("marc", "PUT", `/v1/people/${nadia}/scope`, { entityIds: [] }), ["invalid"], "R7: a limit keeps one entity");
  });

  it("SEC-37 deleting 'Centre bookkeeper' while Nadia holds it is refused with her name; once nobody holds it, it goes", T, async () => {
    expectRefused(await a.call("marc", "PATCH", `/v1/people/${SOFIA}`, { addOns: [{ roleId: bookkeeper, entityIds: null }] }), ["invalid"], "R5: a custom role on a member");
    const refused = await a.call("marc", "DELETE", `/v1/roles/${bookkeeper}`);
    expectRefused(refused, ["conflict"], "deleting a held role");
    expect(errorOf(refused).message).toContain("Nadia Peeters");
    expect(a.rig.sql(`SELECT count(*) FROM role WHERE id = '${bookkeeper}'`)[0]?.[0], "the role stays").toBe("1");
    expectRefused(await a.call("marc", "DELETE", `/v1/roles/${a.roleId("Employee")}`), ["not_allowed"], "a built-in role is never deleted");
    await a.ok("marc", "PATCH", `/v1/people/${nadia}`, { addOns: [] });
    expect(await a.ok("marc", "DELETE", `/v1/roles/${bookkeeper}`)).toMatchObject({ id: bookkeeper, deleted: true });
    expectRefused(await a.call("marc", "GET", `/v1/roles/${bookkeeper}`), ["not_found"], "the deleted role");
  });
});
