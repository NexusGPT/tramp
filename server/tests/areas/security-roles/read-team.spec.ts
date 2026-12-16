import { ERROR_STATUS } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { teamOf } from "../../../src/areas/security-roles/index.js";
import { loadSession, requireRight } from "../../../src/core/access.js";
import { openDatabase } from "../../../src/core/database.js";
import type { CoreDatabase } from "../../../src/core/database.js";
import { ApiFailure } from "../../../src/ports/http.js";
import { freshEmail, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { CAMILLE, NO_DB, MARC, SOFIA, startRolesRig } from "./roles-rig.js";
import type { RolesRig } from "./roles-rig.js";

/**
 * read_team (svc-mobile-home's GET /v1/team/spending, not served in this copy): a person with people reporting to
 * them holds it, a member with nobody reporting keeps 403; teamOf is the manager's line, indirect reports included,
 * never another manager's people and never another organisation's. Checked through the core's own session load and
 * right check; the refusal's HTTP status is read from the contract's ERROR_STATUS table.
 * Lines: Sofia -> Camille; Quinn -> Camille; Paul -> Quinn (indirect for Camille); Rita -> Marc (a second manager);
 * in another organisation, Olga -> Sofia and Oscar -> Camille.
 */
const T = { timeout: TEST_TIMEOUT_MS };
let a: RolesRig;
let db: CoreDatabase;
let org = "";
const id = (name: string) => `per_rt${name}000001`;

async function teamStatus(personId: string): Promise<number> {
  const loaded = await loadSession(db, personId);
  if (loaded === null) throw new Error(`no session for ${personId}`);
  try {
    requireRight(loaded.session, loaded.status, "read_team", { write: false });
    return 200;
  } catch (e) {
    if (!(e instanceof ApiFailure)) throw e;
    return ERROR_STATUS[e.code];
  }
}

function plant(personId: string, organisationId: string, reportsTo: string): void {
  a.rig.sql(`INSERT INTO person (id, organisation_id, name, role, whole_organisation, email, status, created_at, reports_to)
    VALUES ('${personId}', '${organisationId}', '${personId}', 'member', true, '${personId}@tramp-hr.example', 'active', now(), '${reportsTo}')`);
}

beforeAll(async () => {
  if (NO_DB) return;
  a = await startRolesRig("secteam", ["marc"]);
  await a.ok("marc", "GET", "/v1/roles");
  const opened = openDatabase(a.rig.env, (m) => console.error(m));
  if (opened === null) throw new Error("no database");
  db = opened;
  org = a.rig.sql(`SELECT organisation_id FROM person WHERE id = '${MARC}'`)[0]?.[0] ?? "";
  const other = (await a.rig.signUp({ email: freshEmail("olga"), personName: "Olga Other", organisationName: "Other Org", firstEntityName: "Other Co" })).me.organisation.id;
  a.rig.sql(`UPDATE person SET reports_to = '${CAMILLE}' WHERE id = '${SOFIA}'`);
  plant(id("quinn"), org, CAMILLE);
  plant(id("paul"), org, id("quinn"));
  plant(id("rita"), org, MARC);
  plant(id("olga"), other, SOFIA);
  plant(id("oscar"), other, CAMILLE);
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await db?.close();
  await a?.rig.close();
}, RIG_TIMEOUT_MS);

describe.skipIf(NO_DB)("read_team follows reports_to", () => {
  it("a member with people reporting to her holds read_team; her team is her line, indirect reports included", T, async () => {
    expect(a.rig.sql(`SELECT role FROM person WHERE id = '${CAMILLE}'`)[0]?.[0], "Camille is a member").toBe("member");
    expect(await teamStatus(CAMILLE), "Camille, whom Sofia and Quinn report to").toBe(200);
    expect(await teamOf(db.pool, org, CAMILLE), "Sofia, Quinn and Paul (through Quinn); not Rita, not Oscar of the other organisation").toEqual([id("paul"), id("quinn"), SOFIA].sort());
    expect(await teamOf(db.pool, org, MARC), "Marc's line is Rita only").toEqual([id("rita")]);
  });

  it("a member with nobody reporting in her organisation answers 403, a report in another organisation not counted", T, async () => {
    expect(await teamStatus(SOFIA), "Sofia: only Olga of another organisation reports to her").toBe(403);
    expect(await teamOf(db.pool, org, SOFIA)).toEqual([]);
  });

  it("read at each call: once Sofia and Quinn report to Marc, Camille answers 403", T, async () => {
    a.rig.sql(`UPDATE person SET reports_to = '${MARC}' WHERE id IN ('${SOFIA}', '${id("quinn")}')`);
    expect(await teamStatus(CAMILLE), "Camille with nobody left in her organisation").toBe(403);
    a.rig.sql(`UPDATE person SET reports_to = '${CAMILLE}' WHERE id IN ('${SOFIA}', '${id("quinn")}')`);
  });
});
