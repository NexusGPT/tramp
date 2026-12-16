// Protects docs/spec/accounting-coding.md section 9, row 12: "A CSV import silently drops options".
/**
 * Row (area file): Replacing options removes "Lunch" with no preview step; `replaceOptions` without a fresh preview must
 * be `conflict`. Section 6: replaceOptions takes a preview id; `conflict` if the preview is stale.
 * Fails first on: the stub service (previewOptions, replaceOptions answer 501 not_built).
 * Fails on the built service if: a stale preview (one made before a newer preview of the same field) still applies,
 * or a replace runs with no preview at all.
 * Positive control: the fresh preview applies (200) and keeps "Lunch"; the stale one then answers conflict.
 */
import { expect } from "vitest";
import { ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, errorCode, expectBuilt, expectStatus, laneId, lit, people, seedV2, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["previewOptions", "replaceOptions"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc12");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

const MEAL = laneId("af", 3);
const csv = (text: string) => ({ file: { fileName: "meal-types.csv", contentType: "text/csv", contentBase64: Buffer.from(text, "utf8").toString("base64") } });
const previewIdOf = (a: { body: unknown; text: string }) => {
  const id = (a.body as { id?: string; previewId?: string } | null)?.previewId ?? (a.body as { id?: string } | null)?.id;
  expect(id, `the preview answer carries its id: ${a.text.slice(0, 200)}`).toBeTruthy();
  return id!;
};

gate.it("TESTS-MONEY-BOOKS-012 ACC-HR-12 options are never replaced without a fresh preview: a stale preview answers conflict", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["previewOptions", "replaceOptions"]);
  seedV2(rig, "accounting_field", { id: MEAL, organisationId: ORG, entityId: null, kind: "custom", origin: "tramp_only", externalRef: null, name: "Meal type", displayName: "Meal type", helperText: null, type: "single_select", state: "active", aiEligible: false, position: 5, guidance: null, defaultOptionId: null, splittable: false, appears: null, lockedUntilFieldId: null });
  seedV2(rig, "field_option", { id: laneId("afo", 1), organisationId: ORG, fieldId: MEAL, code: "L1", name: "Lunch", description: null, visible: true, externalRef: null, entityIds: [] });
  seedV2(rig, "field_option", { id: laneId("afo", 2), organisationId: ORG, fieldId: MEAL, code: "D1", name: "Dinner", description: null, visible: true, externalRef: null, entityIds: [] });
  const { marc } = await people(rig);
  const lunch = () => Number(rig.sql(`SELECT count(*) FROM field_option WHERE field_id = ${lit(MEAL)} AND name = 'Lunch'`)[0]?.[0]);

  const stale = await callOp(rig, "previewOptions", { who: marc, params: { fieldId: MEAL }, body: csv("code,name\nD1,Dinner\n") });
  expectStatus(stale, 200, "preview 1: a file without Lunch");
  const staleId = previewIdOf(stale);
  const noId = await callOp(rig, "replaceOptions", { who: marc, params: { fieldId: MEAL }, body: {} });
  expect(noId.status, "a replace with no preview id is refused").toBeGreaterThanOrEqual(400);
  expect(lunch(), "Lunch is still there").toBe(1);

  const fresh = await callOp(rig, "previewOptions", { who: marc, params: { fieldId: MEAL }, body: csv("code,name\nL1,Lunch\nD1,Dinner\nB1,Breakfast\n") });
  expectStatus(fresh, 200, "preview 2: a file keeping Lunch, adding Breakfast");
  expectStatus(await callOp(rig, "replaceOptions", { who: marc, params: { fieldId: MEAL }, body: { previewId: previewIdOf(fresh) } }), 200, "control: the fresh preview applies");
  expect(lunch(), "control: Lunch kept").toBe(1);

  const late = await callOp(rig, "replaceOptions", { who: marc, params: { fieldId: MEAL }, body: { previewId: staleId } });
  expect(late.status, `the stale preview must answer 409, answered ${late.status} ${late.text.slice(0, 200)}`).toBe(409);
  expect(errorCode(late), "conflict").toBe("conflict");
  expect(lunch(), "Lunch must not be dropped by a stale preview").toBe(1);
});
