// Protects docs/spec/multi-entity.md section 9, row 10: "Books wrong: a locked booking entity changed".
/**
 * Row (area file): `updateCoding` of the entity field on a movement synced on 10 Nov succeeds; it must answer `conflict`.
 * Fails first on: the stub service (updateCoding answers 501 not_built).
 * Fails on the built service if: the entity field is treated as a tramp-only field after sync.
 * Positive control: the same change on a line to review answers 200.
 */
import { expect } from "vitest";
import { AURORE, LUMEN, MV_GARAGE, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, errorCode, expectBuilt, expectStatus, laneId, lit, movementsOf, people, seedCoding, seedLedgerField, seedV2, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["updateCoding"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("ent10");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const AF_ENTITY = laneId("af", 5);
const ENT_OPT = { aurore: laneId("afo", 501), lumen: laneId("afo", 502) };

gate.it("TESTS-MONEY-BOOKS-090 ENT-HR-10 the booking entity of a synced line cannot change: conflict", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["updateCoding"]);
  seedLedgerField(rig);
  seedV2(rig, "accounting_field", { id: AF_ENTITY, organisationId: ORG, entityId: null, kind: "entity", origin: "accounting_software", externalRef: "odoo:company", name: "Entity", displayName: "Entity", helperText: null, type: "single_select", state: "active", aiEligible: false, position: 2, guidance: null, defaultOptionId: null, splittable: false, appears: null, lockedUntilFieldId: null });
  seedV2(rig, "field_option", { id: ENT_OPT.aurore, organisationId: ORG, fieldId: AF_ENTITY, code: "1", name: "Centre Aurore", description: null, visible: true, externalRef: "odoo:1", entityIds: [AURORE] });
  seedV2(rig, "field_option", { id: ENT_OPT.lumen, organisationId: ORG, fieldId: AF_ENTITY, code: "2", name: "Centre Lumen", description: null, visible: true, externalRef: "odoo:2", entityIds: [LUMEN] });
  const [openMv] = movementsOf(rig, AURORE, 1, [MV_GARAGE]);
  const synced = seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, state: "synced" });
  const open = seedCoding(rig, { n: 2, entityId: AURORE, subjectId: openMv!, state: "to_review" });
  for (const [n, c] of [[11, synced], [12, open]] as const) {
    seedV2(rig, "coding_value", { id: laneId("cv", n), organisationId: ORG, codingId: c.codingId, fieldId: AF_ENTITY, optionId: ENT_OPT.aurore, text: null, flag: null, date: null, source: "person", confidence: null, reason: null, readFrom: null, ruleId: null, setBy: "per_marc0001", setAt: "2026-11-10T09:00:00+01:00", aiOptionId: null, proposalId: null, outsideFilter: false });
  }
  const { marc } = await people(rig);
  const entityOf = (codingId: string) => rig.sql(`SELECT option_id FROM coding_value WHERE coding_id = ${lit(codingId)} AND field_id = ${lit(AF_ENTITY)}`)[0]?.[0];
  const move = { values: { [AF_ENTITY]: { optionId: ENT_OPT.lumen } }, version: 1 };

  const a = await callOp(rig, "updateCoding", { who: marc, params: { codingId: synced.codingId }, body: move });
  expect(a.status, `must be 409, answered ${a.status} ${a.text.slice(0, 200)}`).toBe(409);
  expect(errorCode(a), "conflict").toBe("conflict");
  expect(entityOf(synced.codingId), "the synced line stays booked to Aurore").toBe(ENT_OPT.aurore);
  expectStatus(await callOp(rig, "updateCoding", { who: marc, params: { codingId: open.codingId }, body: move }), 200, "control: a line to review moves");
  expect(entityOf(open.codingId), "control: moved to Lumen").toBe(ENT_OPT.lumen);
});
