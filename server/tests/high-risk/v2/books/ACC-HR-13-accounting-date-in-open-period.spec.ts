// Protects docs/spec/accounting-coding.md section 9, row 13: "An accounting date in a closed period".
/**
 * Row (area file): 2026-09-30 is accepted while Odoo's period is closed to 31 Oct; must be `invalid`.
 * Rule A9: the accounting date must fall in an open period: read from the `accounting` port, else after the entity's
 * `close_date`. This check drives the second branch (accounting settings close_date = 2026-10-31), which needs no
 * outside software; the port branch is the SYNC lock-date path.
 * Fails first on: the stub service (updateAccountingSettings, updateCoding answer 501 not_built).
 * Fails on the built service if: the date is stored without reading the period, or the comparison is off by a day.
 * Positive controls: 2026-11-01 (the first open day) is accepted; the coding keeps its date after the refusal.
 */
import { expect } from "vitest";
import { AURORE, MV_GARAGE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, errorCode, expectBuilt, expectStatus, lit, people, seedCoding, seedLedgerField, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["updateAccountingSettings", "updateCoding"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc13");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-013 ACC-HR-13 an accounting date inside a closed period is refused as invalid", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["updateAccountingSettings", "updateCoding"]);
  seedLedgerField(rig);
  const c = seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, accountingDate: "2026-11-05" });
  const { marc } = await people(rig);
  expectStatus(await callOp(rig, "updateAccountingSettings", { who: marc, params: { entityId: AURORE }, body: { closeDate: "2026-10-31" } }), 200, "the books are closed to 31 Oct");
  const dateOf = () => rig.sql(`SELECT to_char(accounting_date, 'YYYY-MM-DD') FROM coding WHERE id = ${lit(c.codingId)}`)[0]?.[0];

  for (const closed of ["2026-09-30", "2026-10-31"]) {
    const a = await callOp(rig, "updateCoding", { who: marc, params: { codingId: c.codingId }, body: { accountingDate: closed, version: 1 } });
    expect(a.status, `${closed} lies in the closed period: must be 400, answered ${a.status} ${a.text.slice(0, 200)}`).toBe(400);
    expect(errorCode(a), `${closed}: invalid`).toBe("invalid");
    expect(dateOf(), `${closed}: the stored date is unchanged`).toBe("2026-11-05");
  }
  expectStatus(await callOp(rig, "updateCoding", { who: marc, params: { codingId: c.codingId }, body: { accountingDate: "2026-11-01", version: 1 } }), 200, "control: the first open day");
  expect(dateOf(), "control: 2026-11-01 stored").toBe("2026-11-01");
});
