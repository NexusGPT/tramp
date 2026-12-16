import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadSession, requireRight } from "../../../src/core/access.js";
import { openDatabase } from "../../../src/core/database.js";
import type { CoreDatabase } from "../../../src/core/database.js";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { CAMILLE, NO_DB, startRolesRig } from "./roles-rig.js";
import type { RolesRig } from "./roles-rig.js";

/**
 * accounting-sync.md section 6 (:291): `manage_accounting` is the admin's and the finance lead's; `sync_accounting` is
 * the finance lead's and the built-in bookkeeper's, never the admin's. Checked on the stored built-in roles and through
 * the core's own session load and right check (svc-sync's routes are not served in this copy).
 */
const T = { timeout: TEST_TIMEOUT_MS };
let a: RolesRig;
let db: CoreDatabase;
interface Role { builtIn: string | null; actions: string[] }

async function verdict(action: string): Promise<string> {
  const loaded = await loadSession(db, CAMILLE);
  if (loaded === null) throw new Error("no session for Camille");
  try {
    requireRight(loaded.session, loaded.status, action, { write: true });
    return "allowed";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

beforeAll(async () => {
  if (NO_DB) return;
  a = await startRolesRig("secsync", ["marc"]);
  const opened = openDatabase(a.rig.env, (m) => console.error(m));
  if (opened === null) throw new Error("no database");
  db = opened;
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await db?.close();
  await a?.rig.close();
}, RIG_TIMEOUT_MS);

describe.skipIf(NO_DB)("the accounting rights of the built-in roles", () => {
  it("the stored built-in roles: bookkeeper syncs and does not manage; admin manages and does not sync; finance lead both", T, async () => {
    const roles = (await a.ok<{ roles: Role[] }>("marc", "GET", "/v1/roles")).roles;
    const has = (key: string, action: string) => roles.find((r) => r.builtIn === key)?.actions.includes(action);
    expect([has("bookkeeper", "sync_accounting"), has("bookkeeper", "manage_accounting")], "bookkeeper").toEqual([true, false]);
    expect([has("admin", "manage_accounting"), has("admin", "sync_accounting")], "admin").toEqual([true, false]);
    expect([has("finance_lead", "manage_accounting"), has("finance_lead", "sync_accounting")], "finance lead").toEqual([true, true]);
  });

  it("through the right check: an Admin may manage the accounting connection but not sync; a Bookkeeper the reverse", T, async () => {
    a.rig.sql(`UPDATE person SET base_role_id = '${a.roleId("Admin")}' WHERE id = '${CAMILLE}'`);
    expect(await verdict("manage_accounting"), "Admin, manage").toBe("allowed");
    expect(await verdict("sync_accounting"), "Admin, sync").toMatch(/may not sync_accounting \(role policy security-roles\)/);
    a.rig.sql(`UPDATE person SET base_role_id = '${a.roleId("Employee")}' WHERE id = '${CAMILLE}'`);
    a.rig.sql(`INSERT INTO person_role (organisation_id, person_id, role_id, entity_ids) SELECT organisation_id, id, '${a.roleId("Bookkeeper")}', NULL FROM person WHERE id = '${CAMILLE}'`);
    expect(await verdict("sync_accounting"), "Employee + Bookkeeper, sync").toBe("allowed");
    expect(await verdict("manage_accounting"), "Employee + Bookkeeper, manage").toMatch(/may not manage_accounting \(role policy security-roles\)/);
  });
});
