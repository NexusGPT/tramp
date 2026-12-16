// Protects docs/spec/month-end-close.md section 9, row 12: "The reopen of a month erases its history".
/**
 * Row (area file): Reopen October with a reason, close again: the event log holds both closes, the reopen and its reason.
 * Fails first on: the stub service (closePeriod, reopenPeriod answer 501 not_built).
 * Fails on the built service if: the second close overwrites the first's row, or the reason is kept only on the period.
 * Positive control: the close_period row ends `closed`, so the three calls all went through.
 */
import { expect } from "vitest";
import { AURORE, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, lit, people, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["closePeriod", "reopenPeriod"]);

const REASON = "Late invoice of Garage Nordique to book";
let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("close12");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-052 CLOSE-HR-12 close, reopen with a reason, close: the event log keeps all three and the reason", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["closePeriod", "reopenPeriod"]);
  const { marc } = await people(rig);
  const p = { entityId: AURORE, month: "2026-10" };
  expectStatus(await callOp(rig, "closePeriod", { who: marc, params: p, body: { reason: "First close, books money test" } }), 200, "first close");
  expectStatus(await callOp(rig, "reopenPeriod", { who: marc, params: p, body: { reason: REASON } }), 200, "reopen with a reason");
  expectStatus(await callOp(rig, "closePeriod", { who: marc, params: p, body: { reason: "Second close, books money test" } }), 200, "second close");
  expect(rig.sql(`SELECT state FROM close_period WHERE entity_id = ${lit(AURORE)} AND month = '2026-10'`).map((r) => r[0]), "control: October ends closed").toContain("closed");

  const rows = rig.sql(`SELECT action, detail::text FROM event_log WHERE organisation_id = '${ORG}' AND action IN ('closePeriod', 'reopenPeriod') ORDER BY at, id`);
  expect(rows.filter(([a]) => a === "closePeriod").length, "both closes are in the event log").toBe(2);
  const reopen = rows.filter(([a]) => a === "reopenPeriod");
  expect(reopen.length, "the reopen is in the event log").toBe(1);
  expect(reopen[0]![1], "the reopen's event carries its reason").toContain(REASON);
});
