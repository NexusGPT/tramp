/**
 * core-seams-v3 round 2 (the cash read's probe P3): a role add-on limited to some companies grants its actions in
 * those companies only. entitiesWithRight(session, status, action) gives the companies where the person holds the
 * action (base role, groups, and each add-on's entityIds, within the invite), and the core refuses a path, query or
 * body entity outside it with not_found, like a company outside the invite. Needs TRAMP_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadSession } from "../../src/core/access.js";
import type { CoreDatabase } from "../../src/core/database.js";
import { openDatabase } from "../../src/core/database.js";
import { entitiesWithRight } from "../../src/ports/index.js";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../high-risk/rig.js";
import { startCoreRig, type CoreRig } from "./core-rig.js";

const T = { timeout: TEST_TIMEOUT_MS };
let c: CoreRig;
let db: CoreDatabase;
beforeAll(async () => {
  c = await startCoreRig("csentityrights");
  // Camille's invite covers Aurore and Lumen; her base role reads, and her cash add-on is limited to Aurore
  c.rig.sql(`INSERT INTO person_entity (person_id, entity_id, organisation_id) VALUES ('per_camille1', 'ent_lumen001', 'org_demogroup') ON CONFLICT DO NOTHING;
    INSERT INTO role (id, organisation_id, name, kind, actions, scopable) VALUES ('rol_csbase0001', 'org_demogroup', 'CS base', 'base', '{read}', false), ('rol_cscash0001', 'org_demogroup', 'CS cash', 'add_on', '{read_cash}', true);
    UPDATE person SET base_role_id = 'rol_csbase0001' WHERE id = 'per_camille1';
    INSERT INTO person_role (organisation_id, person_id, role_id, entity_ids) VALUES ('org_demogroup', 'per_camille1', 'rol_cscash0001', '{ent_aurore01}')`);
  db = openDatabase(c.rig.env, () => undefined) as CoreDatabase;
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await db?.close();
  await c?.close();
});

describe("CS3-ENTRIGHTS a right limited to some companies", () => {
  it("entitiesWithRight: read_cash in Aurore only; read in both companies of the invite", T, async () => {
    const s = await loadSession(db, c.camille.personId);
    expect(s?.session.entityIds.slice().sort(), "the invite").toEqual(["ent_aurore01", "ent_lumen001"]);
    expect(entitiesWithRight(s!.session, s!.status, "read_cash")).toEqual(["ent_aurore01"]);
    expect(entitiesWithRight(s!.session, s!.status, "read").slice().sort()).toEqual(["ent_aurore01", "ent_lumen001"]);
  });

  it("a Lumen read of cash answers not_found; the Aurore one is served", T, async () => {
    const lumen = await c.inject("GET", "/v1/cash/accounts?entityId=ent_lumen001", { token: c.camille.token });
    expect([lumen.status, (lumen.body as { error?: { code: string } }).error?.code], lumen.text.slice(0, 200)).toEqual([404, "not_found"]);
    const aurore = await c.inject("GET", "/v1/cash/accounts?entityId=ent_aurore01", { token: c.camille.token });
    expect(aurore.status, aurore.text.slice(0, 200)).toBe(200);
  });
});
