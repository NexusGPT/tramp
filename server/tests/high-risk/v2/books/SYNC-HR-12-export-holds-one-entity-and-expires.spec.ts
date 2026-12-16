// Protects docs/spec/accounting-sync.md section 9, row 12: "An export file of one entity holds another's rows".
/**
 * Row (area file): An export for Cobalt must hold only Cobalt rows; its signed link must stop working after its expiry.
 * Fails first on: the stub service (exportItems answers 501 not_built).
 * Fails on the built service if: the export selects ready items by organisation, or the link checks no expiry.
 * Positive controls: the file holds the Cobalt line; the link works before the expiry.
 */
import { expect } from "vitest";
import { AURORE, COBALT, MV_GARAGE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, errorCode, expectBuilt, expectStatus, movableClock, movementFacts, movementsOf, people, seedCoding, seedLedgerField, seedStore, laneId, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["exportItems"]);

const clock = movableClock("2026-11-17T10:00:00+01:00");
let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync12", { clock });
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-032 SYNC-HR-12 a Cobalt export holds only Cobalt rows and its link stops after expiry", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["exportItems"]);
  seedLedgerField(rig);
  seedStore(rig, "connection", { id: laneId("con", 3), entityId: COBALT, kind: "accounting", provider: "file", state: "linked", accessEndsOn: null, lastReadAt: null, label: "File export", remoteCompanyId: null, baseUrl: null, isActive: true });
  const [cobaltMv] = movementsOf(rig, COBALT, 1);
  seedCoding(rig, { n: 1, entityId: COBALT, subjectId: cobaltMv!, state: "ready" });
  seedCoding(rig, { n: 2, entityId: AURORE, subjectId: MV_GARAGE, state: "ready" });
  const { marc } = await people(rig);

  const exp = await callOp(rig, "exportItems", { who: marc, body: { entityId: COBALT, subjectKind: "bank_movement", itemIds: null, allReady: true, layoutId: null, choice: "just_download" } });
  expectStatus(exp, 200, "Marc exports Cobalt's ready lines");
  const link = JSON.stringify(exp.body).match(/"(https?:\/\/[^"]+|\/v1\/[^"]+)"/)?.[1];
  expect(link, `the answer carries the file link: ${exp.text.slice(0, 200)}`).toBeTruthy();
  const path = link!.replace(/^https?:\/\/[^/]+/, "");

  const file = await rig.call("GET", path);
  expectStatus(file, 200, "control: the link works before its expiry");
  expect(file.text, "control: the Cobalt line is in the file").toContain(movementFacts(rig, cobaltMv!).counterparty.slice(0, 12));
  expect(file.text, "no Aurore row").not.toContain("Garage Nordique");
  expect(file.text, "no Aurore payment id").not.toContain(MV_GARAGE);

  clock.set("2026-12-17T10:00:00+01:00");
  const late = await rig.call("GET", path);
  // The files route's own refusal of a past expiry (routes/files.ts): 403 not_allowed, never a 500 or a 404.
  expect(late.status, `a month later the link must stop working, answered ${late.status} ${late.text.slice(0, 160)}`).toBe(403);
  expect(errorCode(late), "the link has expired: not_allowed").toBe("not_allowed");
  expect(late.text, "and gives nothing of the file").not.toContain(movementFacts(rig, cobaltMv!).counterparty.slice(0, 12));
});
