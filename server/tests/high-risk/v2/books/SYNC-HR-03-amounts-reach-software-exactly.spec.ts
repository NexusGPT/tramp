// Protects docs/spec/accounting-sync.md section 9, row 3: "A synced amount drifts by rounding".
/**
 * Row (area file): €1,731.40 (173140 cents) must reach each connector as exactly 1731.40, and €0.10 + €0.20 lines must
 * total €0.30 in the software. Money rule (docs/DIGEST-V2.md): integer minor units, one rounding at the end.
 * Fails first on: the stub service (startSyncRun answers 501 not_built).
 * Fails on the built service if: cents are divided as floats (1731.3999…), or line amounts are summed as floats.
 * Positive control: both entries reach the software (the zero drift is measured on real pushes).
 */
import { expect } from "vitest";
import { AURORE, AURORE_IBAN, MV_GARAGE, OPT, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, eur, expectBuilt, expectStatus, laneId, people, portLog, runAreaJobs, seedCoding, seedLedgerField, seedMovement, seedOdooConnection, seedSyncSetting, seedV2, textOf, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["startSyncRun"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync03");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

/** A decimal amount as the connector sent it, in cents, refusing anything that is not exactly two decimals of cents. */
function exactCents(v: unknown): number {
  const text = typeof v === "number" ? String(v) : String(v);
  expect(text, `an amount must be a plain decimal, got ${text}`).toMatch(/^-?\d+(\.\d{1,2})?$/);
  const [whole, frac = ""] = text.replace("-", "").split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

gate.it("TESTS-MONEY-BOOKS-023 SYNC-HR-03 €1,731.40 reaches the software as 1731.40 and €0.10 + €0.20 lines total €0.30", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["startSyncRun"]);
  seedLedgerField(rig);
  seedOdooConnection(rig, 1, AURORE, "1");
  seedSyncSetting(rig, 1, AURORE, "bank_movement", false);
  seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, state: "ready" });
  const small = seedMovement(rig, { n: 1, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-13", cents: 30, counterparty: "Parking Meter" });
  for (const [i, cents] of [[1, 10], [2, 20]] as const) {
    seedV2(rig, "movement_line", { id: laneId("mvl", i), organisationId: ORG, movementId: small, amount: eur(cents), memo: `line ${i}`, position: i });
    seedCoding(rig, { n: 10 + i, entityId: AURORE, subjectType: "movement_line", subjectId: laneId("mvl", i), state: "ready", option: OPT.o6040 });
  }
  const { marc } = await people(rig);
  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } }), 201, "Marc taps Sync all");
  await runAreaJobs(rig, "sync", { today: "2026-11-17", now: "2026-11-17T10:00:00+01:00" });

  const entries = await portLog<{ amount?: unknown; lines?: Array<{ amount?: unknown }> }>(rig, "accounting", "entries");
  const garage = entries.filter((e) => textOf(e).includes(MV_GARAGE));
  expect(garage.length, "control: the Garage Nordique entry reached the software").toBe(1);
  expect(String(garage[0]!.amount), "exactly 1731.40").toMatch(/^1731\.40?$/);
  expect(exactCents(garage[0]!.amount), "173140 cents, no drift").toBe(173140);

  const parking = entries.filter((e) => textOf(e).includes(small));
  expect(parking.length, "control: the split payment reached the software").toBe(1);
  const lines = parking[0]!.lines ?? [];
  expect(lines.map((l) => exactCents(l.amount)).sort((a, b) => a - b), "lines of 0.10 and 0.20").toEqual([10, 20]);
  if (parking[0]!.amount !== undefined) expect(exactCents(parking[0]!.amount), "the entry totals 0.30 exactly").toBe(30);
});
