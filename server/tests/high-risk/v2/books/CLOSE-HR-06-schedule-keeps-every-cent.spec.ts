// Protects docs/spec/month-end-close.md section 9, row 6: "A schedule loses or creates a cent".
/**
 * Row (area file): AXA €1,200.00 over 7 months: the sum of the entries equals 120000 cents exactly.
 * Fails first on: the stub service (createSchedule, listSchedules answer 501 not_built).
 * Fails on the built service if: each month is rounded on its own (7 × 17143 = 120001, or 7 × 17142 = 119994).
 * Positive control: 7 entries exist, each 17142 or 17143 cents (the split is even to the cent).
 * Reads: the entries of store `schedule_entry` (no contract schema: an assumption listed in the handoff).
 */
import { expect } from "vitest";
import { AF_LEDGER, AURORE, AURORE_IBAN, OPT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, eur, expectBuilt, expectStatus, lit, people, seedLedgerField, seedMovement, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["createSchedule", "listSchedules"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("close06");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-046 CLOSE-HR-06 €1,200.00 spread over 7 months adds up to 120000 cents exactly", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["createSchedule", "listSchedules"]);
  seedLedgerField(rig);
  const axa = seedMovement(rig, { n: 1, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-02", cents: 120000, counterparty: "AXA Belgium" });
  const { marc } = await people(rig);
  const created = await callOp(rig, "createSchedule", {
    who: marc,
    body: { entityId: AURORE, subjectType: "movement", subjectId: axa, kind: "prepaid", start: "2026-11-01", end: "2027-05-31", total: eur(120000), accounts: { prepaid: OPT.o6040, expense: OPT.o6150, fieldId: AF_LEDGER } },
  });
  expectStatus(created, 201, "Marc spreads AXA over 7 months");
  const scheduleId = (created.body as { id: string }).id;

  const cols = new Set(rig.sql(`SELECT column_name FROM information_schema.columns WHERE table_name = 'schedule_entry'`).map((r) => r[0]));
  const amount = cols.has("amount_cents") ? "amount_cents" : "(amount->>'cents')::bigint";
  const entries = rig.sql(`SELECT ${amount} FROM schedule_entry WHERE schedule_id = ${lit(scheduleId)}`).map((r) => Number(r[0]));
  expect(entries.length, "control: one entry per month, 7").toBe(7);
  for (const e of entries) expect([17142, 17143], `entry of ${e} cents`).toContain(e);
  expect(entries.reduce((s, e) => s + e, 0), "the entries add up to 120000 cents").toBe(120000);
});
