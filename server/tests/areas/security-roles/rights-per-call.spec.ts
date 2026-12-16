import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEMO_TODAY, expectRefused, expectStatus, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { CAMILLE, NO_DB, DELVAUX, errorOf, startRolesRig } from "./roles-rig.js";
import type { RolesRig } from "./roles-rig.js";

/**
 * HIGH RISK: a person's version 2 roles are read from the database at EVERY call (the rights loader of
 * core/access.ts loadSession), never from a per-process copy. A role written by another server is seen at the next
 * call; a fresh app instance (a restart) decides by the stored role at its very first call; and the roles policy is
 * asked before the area defaults (reports' member rule, order 10), so an Employee does not get the reports rights.
 */
const T = { timeout: TEST_TIMEOUT_MS };
const APPROVE = { warningsShown: ["new_bank_account"] };
let a: RolesRig;
const setBase = (roleName: string) => a.rig.sql(`UPDATE person SET base_role_id = '${a.roleId(roleName)}' WHERE id = '${CAMILLE}'`);

beforeAll(async () => {
  if (NO_DB) return;
  a = await startRolesRig("secrights", ["marc", "camille"]);
  await a.ok("marc", "GET", "/v1/roles");
}, RIG_TIMEOUT_MS);
afterAll(async () => void (await a?.rig.close()), RIG_TIMEOUT_MS);

describe.skipIf(NO_DB)("rights are read at every call", () => {
  it("a role written by another server (straight into the database) decides Camille's next call", T, async () => {
    expectStatus(await a.call("camille", "GET", `/v1/bills/${DELVAUX}`), 200, "a call with Camille's rights as they were (no version 2 role)");
    await a.ok("marc", "GET", `/v1/people/${CAMILLE}`);
    setBase("Employee");
    const refused = await a.call("camille", "POST", `/v1/bills/${DELVAUX}/approve`, APPROVE);
    expectRefused(refused, ["not_allowed"], "Camille, made an Employee by another server, approves");
    expect(errorOf(refused).message).toContain("role policy security-roles");
    a.rig.sql(`UPDATE person SET base_role_id = NULL WHERE id = '${CAMILLE}'`);
  });

  it("a fresh app instance (a restart) refuses an Employee at its first call, and lets the same call pass once she is a Member", T, async () => {
    setBase("Employee");
    vi.resetModules();
    const { buildApp } = await import("../../../src/app.js");
    const { buildPorts } = await import("../../../src/ports/build.js");
    const { readEnv } = await import("../../../src/ports/env.js");
    const env = readEnv({ TZ: "Europe/Brussels", TRAMP_TODAY: DEMO_TODAY, TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no", TRAMP_FILES_DIR: join(tmpdir(), `tramp-secrights-${process.pid}`), TRAMP_DATABASE_URL: a.rig.dbUrl ?? "" });
    const { app } = await buildApp({ env, ports: buildPorts(env) });
    const approve = () => app.inject({ method: "POST", url: `/v1/bills/${DELVAUX}/approve`, headers: { authorization: `Bearer ${a.tokens.camille ?? ""}` }, payload: APPROVE });
    try {
      const first = await approve();
      expect([first.statusCode, first.body.includes("role policy security-roles")], `the first call of the fresh instance: ${first.body.slice(0, 200)}`).toEqual([403, true]);
      setBase("Member");
      const second = await approve();
      expect(second.statusCode, `as a Member: ${second.body.slice(0, 200)}`).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("the roles policy is asked before the reports default: an Employee gets not_allowed on read_reports, a Member passes", T, async () => {
    setBase("Employee");
    const refused = await a.call("camille", "GET", "/v1/report-templates");
    expectRefused(refused, ["not_allowed"], "an Employee (version 1 column member) lists report templates");
    expect(errorOf(refused).message).toContain("role policy security-roles");
    setBase("Member");
    expectStatus(await a.call("camille", "GET", "/v1/report-templates"), 200, "a Member lists report templates");
  });

  it("H5 an action switched off a role is refused at the next call; switched on again, it answers", T, async () => {
    const member = a.roleId("Member");
    setBase("Member");
    expectStatus(await a.call("camille", "GET", "/v1/report-templates"), 200, "a Member reads report templates");
    const actions = (await a.ok<{ actions: string[] }>("marc", "GET", `/v1/roles/${member}`)).actions;
    await a.ok("marc", "PATCH", `/v1/roles/${member}`, { actions: actions.filter((x) => x !== "read_reports") });
    const refused = await a.call("camille", "GET", "/v1/report-templates");
    expectRefused(refused, ["not_allowed"], "read_reports switched off the Member role");
    expect(errorOf(refused).message).toContain("role policy security-roles");
    await a.ok("marc", "PATCH", `/v1/roles/${member}`, { actions });
    expectStatus(await a.call("camille", "GET", "/v1/report-templates"), 200, "switched on again");
  });

  it("R3 a right held through a group counts, and stops when she leaves the group", T, async () => {
    setBase("Employee");
    expectRefused(await a.call("camille", "GET", "/v1/report-templates"), ["not_allowed"], "an Employee alone");
    const group = await a.ok<{ id: string }>("marc", "POST", "/v1/groups", { name: "Report readers", members: [CAMILLE], roles: [a.roleId("Member")] }, 201);
    expectStatus(await a.call("camille", "GET", "/v1/report-templates"), 200, "an Employee in a group holding Member");
    await a.ok("marc", "PATCH", `/v1/groups/${group.id}`, { members: [] });
    expectRefused(await a.call("camille", "GET", "/v1/report-templates"), ["not_allowed"], "out of the group");
  });

  it("H5 a role's actions written by another writer (straight into the database, as svc-developer's store does) decide the next call", T, async () => {
    const member = a.roleId("Member");
    setBase("Member");
    expectStatus(await a.call("camille", "GET", "/v1/report-templates"), 200, "a Member reads report templates");
    a.rig.sql(`UPDATE role SET actions = array_remove(actions, 'read_reports') WHERE id = '${member}'`);
    expectRefused(await a.call("camille", "GET", "/v1/report-templates"), ["not_allowed"], "read_reports removed by another writer");
    a.rig.sql(`UPDATE role SET actions = array_append(actions, 'read_reports') WHERE id = '${member}'`);
    expectStatus(await a.call("camille", "GET", "/v1/report-templates"), 200, "put back by another writer");
  });

  it("R3 a group's role or membership removed by another writer stops the right at the next call", T, async () => {
    setBase("Employee");
    const group = await a.ok<{ id: string }>("marc", "POST", "/v1/groups", { name: "Readers by SQL", members: [CAMILLE], roles: [a.roleId("Member")] }, 201);
    expectStatus(await a.call("camille", "GET", "/v1/report-templates"), 200, "through the group");
    a.rig.sql(`DELETE FROM group_role WHERE group_id = '${group.id}'`);
    expectRefused(await a.call("camille", "GET", "/v1/report-templates"), ["not_allowed"], "the group's role removed by another writer");
    a.rig.sql(`INSERT INTO group_role (organisation_id, group_id, role_id) SELECT organisation_id, id, '${a.roleId("Member")}' FROM people_group WHERE id = '${group.id}'`);
    expectStatus(await a.call("camille", "GET", "/v1/report-templates"), 200, "the role back");
    a.rig.sql(`DELETE FROM group_person WHERE group_id = '${group.id}'`);
    expectRefused(await a.call("camille", "GET", "/v1/report-templates"), ["not_allowed"], "her membership removed by another writer");
  });

  it("H5 an add-on removed by another writer (person_role deleted in the database) stops its right at the next call", T, async () => {
    setBase("Employee");
    const reader = await a.ok<{ id: string }>("marc", "POST", "/v1/roles", { name: "Report reader", actions: ["read", "read_reports"] }, 201);
    await a.ok("marc", "PATCH", `/v1/people/${CAMILLE}`, { addOns: [{ roleId: reader.id, entityIds: null }] });
    expectStatus(await a.call("camille", "GET", "/v1/report-templates"), 200, "through the add-on");
    a.rig.sql(`DELETE FROM person_role WHERE person_id = '${CAMILLE}'`);
    expectRefused(await a.call("camille", "GET", "/v1/report-templates"), ["not_allowed"], "the add-on removed by another writer");
  });
});
