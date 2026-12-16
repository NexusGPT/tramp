import { spawnSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isMissingStore } from "../../../src/areas/security-roles/store-state.js";
import { expectStatus, RIG_TIMEOUT_MS, SERVER_DIR, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { CAMILLE, NO_DB, DELVAUX, errorOf, startRolesRig } from "./roles-rig.js";
import type { RolesRig } from "./roles-rig.js";

/**
 * The rights loader reads a person's version 2 roles at every call. Only "no such table" (42P01) and "no such column"
 * (42703), on a database that NEVER had version 2 roles, mean "no version 2 role" (the version 1 tests build such a
 * database: api-auth, server-core). Any other error fails the call; a database that LOST its roles (migration 0004 down,
 * a restore, a manual drop) refuses every call (fail closed), so an Employee is never judged by version 1's member
 * rights (which approve bills). Camille is an Employee in each case: her approval must never pass.
 */
const T = { timeout: TEST_TIMEOUT_MS };
const APPROVE = { warningsShown: ["new_bank_account"] };
const approvals = (a: RolesRig) => a.rig.sql(`SELECT count(*) FROM approval WHERE bill_id = '${DELVAUX}'`)[0]?.[0];

async function employeeCamille(name: string): Promise<RolesRig> {
  const a = await startRolesRig(name, ["marc", "camille"]);
  await a.ok("marc", "GET", "/v1/roles");
  a.rig.sql(`UPDATE person SET base_role_id = '${a.roleId("Employee")}' WHERE id = '${CAMILLE}'`);
  expect(errorOf(await a.call("camille", "POST", `/v1/bills/${DELVAUX}/approve`, APPROVE)).code, "an Employee may not approve").toBe("not_allowed");
  return a;
}

describe("the error filter of the rights loader, without a database", () => {
  it("only 42P01 (no such table) and 42703 (no such column) read as a missing store; any other error does not", () => {
    expect([isMissingStore({ code: "42P01" }), isMissingStore({ code: "42703" })]).toEqual([true, true]);
    for (const other of [{ code: "22012" }, { code: "57P01" }, { code: "08006" }, { code: "42501" }, new Error("timeout"), null]) {
      expect(isMissingStore(other), `${JSON.stringify(other)} is not a missing store`).toBe(false);
    }
  });
});

describe.skipIf(NO_DB)("the rights loader on a broken role store (migrated to 0004)", () => {
  let a: RolesRig;
  beforeAll(async () => void (a = await employeeCamille("secclosed")), RIG_TIMEOUT_MS);
  afterAll(async () => void (await a?.rig.close()), RIG_TIMEOUT_MS);

  it("another error (a division by zero inside the group roles) fails the call: never 'no version 2 role'", T, async () => {
    const before = approvals(a);
    // group_role becomes a view whose WHERE divides by zero: every read of it raises 22012. The role table stays
    // readable, so only the loader's error filter stands between this error and version 1's member rights.
    a.rig.sql(`ALTER TABLE group_role RENAME TO group_role_saved; CREATE VIEW group_role AS SELECT g.* FROM group_role_saved g WHERE 1 / 0 = 1`);
    try {
      const r = await a.call("camille", "POST", `/v1/bills/${DELVAUX}/approve`, APPROVE);
      expect([r.status, errorOf(r).code], `the call fails as it is: ${r.text.slice(0, 160)}`).toEqual([500, "internal"]);
      expect(approvals(a), "no approval written").toBe(before);
    } finally {
      a.rig.sql(`DROP VIEW group_role; ALTER TABLE group_role_saved RENAME TO group_role`);
    }
  });

  it("a dropped base_role_id on a database that ran 0004 refuses every call (500, the store named), never member rights", T, async () => {
    const before = approvals(a);
    a.rig.sql(`ALTER TABLE person DROP COLUMN base_role_id`);
    const r = await a.call("camille", "POST", `/v1/bills/${DELVAUX}/approve`, APPROVE);
    expect([r.status, errorOf(r).code], r.text.slice(0, 200)).toEqual([500, "internal"]);
    expect(errorOf(r).message).toMatch(/version 2 role store is missing .* ran migration 0004/);
    expect((await a.call("marc", "GET", "/v1/me")).status, "every call, the finance lead's too").toBe(500);
    expect(approvals(a), "no approval written").toBe(before);
  });
});

describe.skipIf(NO_DB)("the rights loader after `migrate down` of 0004 (roles were written)", () => {
  let a: RolesRig;
  beforeAll(async () => {
    a = await employeeCamille("secdown");
    const down = spawnSync("npm", ["run", "-s", "migrate", "--", "down"], { cwd: SERVER_DIR, encoding: "utf8", env: { ...process.env, TRAMP_DATABASE_URL: a.rig.dbUrl ?? "" } });
    if (down.status !== 0) throw new Error(`migrate down: exit ${down.status} ${down.stderr}`);
  }, RIG_TIMEOUT_MS);
  afterAll(async () => void (await a?.rig.close()), RIG_TIMEOUT_MS);

  it("0004 reversed while roles exist: every call is refused, never member rights", T, async () => {
    expect(a.rig.sql(`SELECT count(*) FROM schema_migration WHERE id LIKE '0004%'`)[0]?.[0], "0004 is no longer recorded").toBe("0");
    const r = await a.call("camille", "POST", `/v1/bills/${DELVAUX}/approve`, APPROVE);
    expect([r.status, errorOf(r).code], r.text.slice(0, 200)).toEqual([500, "internal"]);
    expect(errorOf(r).message).toMatch(/version 2 role store is missing .* holds roles/);
    expectStatus(await a.rig.call("GET", "/health"), 200, "the service itself still answers");
  });
});
