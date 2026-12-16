import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerRolePolicy } from "../../../src/core/access.js";
import { CAMILLE, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, expectStatus, startRig, type Rig, type SignedIn } from "../../high-risk/rig.js";
import { body, cell } from "./helpers.js";

/**
 * SPEC SOURCE: docs/spec/mobile-app.md APP-17, I8, 6.1 getTeamSpending ("not_allowed (no reports)") and section 9 row
 * 11 ("Camille's GET /v1/team/spending for November lists Inès only, not Lucas of Lumen"); reimbursements.md 5 (the
 * pay_back states of 0003). The role check of a manager who is a `member` belongs to security-roles.md: a stand-in
 * policy here lets read_team through, so the part's own "no reports" refusal is what answers.
 */
let rig: Rig;
let camille: SignedIn;
let marc: SignedIn;
let offPolicy: () => void;
type Report = { personId: string; byCategory: Array<{ category: string; cents: number; currency: string }>; waitingCount: number };
const team = async (who: SignedIn) => (body(await rig.call("GET", "/v1/team/spending?month=2026-11", { token: who.token })).reports ?? []) as Report[];
const ines = (rs: Report[]) => rs.find((r) => r.personId === "per_ines00001");
const total = (r: Report | undefined) => (r?.byCategory ?? []).reduce((s, c) => s + c.cents, 0);
const payBack = (id: string, entity: string, state: string) =>
  rig.sql(`INSERT INTO pay_back (id, organisation_id, entity_id, kind, state, payee_person_id, submitted_by, merchant, amount_cents, amount_currency, purchase_date, source)
    VALUES ('${id}', 'org_demogroup', '${entity}', 'purchase', '${state}', 'per_ines00001', 'per_ines00001', 'Test shop', 1000, 'EUR', DATE '2026-11-10', 'form')`);

beforeAll(async () => {
  rig = await startRig({ name: "mhteam", seed: true });
  offPolicy = registerRolePolicy({ name: "test-read-team (stand-in for security-roles.md)", decide: ({ action }) => (action === "read_team" ? "allow" : "abstain") });
  [camille, marc] = [await rig.signIn(CAMILLE), await rig.signIn(MARC)];
  // The base seed loads its version 2 people at their journey's start; this file writes its own: two report to Camille, one to Marc.
  for (const [id, name, email, boss] of [["per_ines00001", "Inès Lambert", "ines.team@centres-example.test", "per_camille1"], ["per_julien0001", "Julien Peeters", "julien.team@centres-example.test", "per_camille1"], ["per_nora00001", "Nora Willems", "nora.team@centres-example.test", "per_marc0001"]]) {
    rig.sql(`INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, job_title, created_at, reports_to) VALUES ('${id}', 'org_demogroup', '${name}', '${email}', 'active', 'member', false, NULL, now(), '${boss}')`);
    rig.sql(`INSERT INTO person_entity (person_id, entity_id, organisation_id) VALUES ('${id}', 'ent_aurore01', 'org_demogroup')`);
  }
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  offPolicy?.();
  await rig?.close();
}, RIG_TIMEOUT_MS);

describe("team spending", () => {
  it("SVC-MOBILE-HOME-060 high-risk 11: Camille's team holds Inès and Julien only; Lumen spending and Lumen pay-backs are left out; a pending pay-back counts as waiting", async () => {
    const before = await team(camille);
    expect(before.map((r) => r.personId).sort()).toEqual(["per_ines00001", "per_julien0001"]);
    const [sum, waiting] = [total(ines(before)), ines(before)?.waitingCount ?? -1];
    const lumenMv = cell(rig, `SELECT id FROM movement WHERE entity_id = 'ent_lumen001' AND direction = 'out' AND to_char(date, 'YYYY-MM') = '2026-11' ORDER BY id LIMIT 1`);
    rig.sql(`INSERT INTO expense (id, organisation_id, entity_id, movement_id, spender_person_id, state, cleared_by_ai, changed_after_sync) SELECT 'exp_ineslumen1', 'org_demogroup', m.entity_id, m.id, 'per_ines00001', 'to_complete', false, false FROM movement m WHERE m.id = '${lumenMv}'`);
    payBack("pb_ineslumen01", "ent_lumen001", "pending");
    const lumen = ines(await team(camille));
    expect([total(lumen), lumen?.waitingCount], "nothing of Lumen reaches Camille").toEqual([sum, waiting]);
    payBack("pb_inesaurore1", "ent_aurore01", "pending");
    const aurore = ines(await team(camille));
    expect([total(aurore), aurore?.waitingCount], "an Aurore pending pay-back is summed and waits").toEqual([sum + 1000, waiting + 1]);
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-061 a person with nobody reporting to them is refused by this part, not only by the role default", async () => {
    const julien = await rig.signIn("julien.team@centres-example.test");
    const a = await rig.call("GET", "/v1/team/spending?month=2026-11", { token: julien.token });
    expect([a.status, body(a).error?.code, body(a).error?.message]).toEqual([403, "not_allowed", "nobody reports to this person"]);
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-062 a finance lead sees the people of their own organisation who report to them, never another organisation's", async () => {
    const other = cell(rig, "SELECT id FROM person WHERE organisation_id = 'org_team00001' ORDER BY id LIMIT 1");
    rig.sql(`UPDATE person SET reports_to = 'per_marc0001' WHERE id = '${other}'`);
    const a = await rig.call("GET", "/v1/team/spending?month=2026-11", { token: marc.token });
    expectStatus(a, 200, "getTeamSpending as Marc");
    expect((body(a).reports as Report[]).map((r) => r.personId)).toEqual(["per_nora00001"]);
  }, TEST_TIMEOUT_MS);
});
