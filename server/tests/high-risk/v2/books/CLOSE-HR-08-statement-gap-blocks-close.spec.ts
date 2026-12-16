// Protects docs/spec/month-end-close.md section 9, row 8: "A reconciliation hides a gap".
/**
 * Row (area file): Remove one €3.50 movement from the test bank feed: the statement shows `gap` €3.50 and Close is
 * disabled. Arrangement: October statements whose closing balances come from the movements tramp holds; Aurore's
 * carries one more €3.50 payment than tramp holds (the payment missing from the feed).
 * Fails first on: the stub service (refreshReconciliation, closePeriod answer 501 not_built).
 * Fails on the built service if: the check compares counts, rounds, or lets Close go through without the
 * "close anyway" reason.
 * Positive control: Lumen's statement, built from its own movements, is `balanced`.
 */
import { expect } from "vitest";
import { AURORE, AURORE_IBAN, LUMEN, LUMEN_IBAN, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, eur, errorCode, expectBuilt, expectStatus, laneId, lit, moneyOf, people, seedV2, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["refreshReconciliation", "closePeriod"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("close08");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

function octoberNet(rig: Rig, entityId: string): { totalIn: number; totalOut: number } {
  const [inC, outC] = rig.sql(`SELECT coalesce(sum(amount_cents) FILTER (WHERE direction = 'in'), 0), coalesce(sum(amount_cents) FILTER (WHERE direction = 'out'), 0) FROM movement WHERE entity_id = ${lit(entityId)} AND date BETWEEN '2026-10-01' AND '2026-10-31'`)[0]!;
  return { totalIn: Number(inC), totalOut: Number(outC) };
}

gate.it("TESTS-MONEY-BOOKS-048 CLOSE-HR-08 a statement €3.50 off the movements shows gap €3.50 and Close is refused", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["refreshReconciliation", "closePeriod"]);
  const opening = 5_000_000;
  const seedStatement = (n: number, entityId: string, iban: string, extraOut: number) => {
    const { totalIn, totalOut } = octoberNet(rig, entityId);
    const id = laneId("bst", n);
    seedV2(rig, "bank_statement", {
      id, organisationId: ORG, entityId, bankAccountIban: iban, periodFrom: "2026-10-01", periodTo: "2026-10-31", source: "bank_link",
      opening: { cents: opening, currency: "EUR", sign: "positive" }, closing: { cents: opening + totalIn - totalOut - extraOut, currency: "EUR", sign: "positive" },
      totalIn: eur(totalIn), totalOut: eur(totalOut + extraOut), check: "unknown", gap: null, documentId: null, readConfidence: null,
    });
    return id;
  };
  const aurore = seedStatement(1, AURORE, AURORE_IBAN, 350);
  const lumen = seedStatement(2, LUMEN, LUMEN_IBAN, 0);
  const { marc } = await people(rig);

  expectStatus(await callOp(rig, "refreshReconciliation", { who: marc, body: { entityId: AURORE, month: "2026-10", bankAccountIban: AURORE_IBAN } }), 200, "refresh Aurore October");
  expectStatus(await callOp(rig, "refreshReconciliation", { who: marc, body: { entityId: LUMEN, month: "2026-10", bankAccountIban: LUMEN_IBAN } }), 200, "refresh Lumen October");
  expect(rig.sql(`SELECT "check" FROM bank_statement WHERE id = ${lit(lumen)}`)[0]?.[0], "control: Lumen's statement is balanced").toBe("balanced");
  expect(rig.sql(`SELECT "check" FROM bank_statement WHERE id = ${lit(aurore)}`)[0]?.[0], "Aurore's statement shows a gap").toBe("gap");
  expect(moneyOf(rig, "bank_statement", aurore, "gap")?.cents, "the gap is €3.50").toBe(350);

  const close = await callOp(rig, "closePeriod", { who: marc, params: { entityId: AURORE, month: "2026-10" }, body: {} });
  expect(close.status, `Close must be refused while the gap stands, answered ${close.status} ${close.text.slice(0, 200)}`).toBeGreaterThanOrEqual(400);
  expect(["invalid", "conflict", "not_allowed"], "a refusal code").toContain(errorCode(close));
  expect(rig.sql(`SELECT state FROM close_period WHERE entity_id = ${lit(AURORE)} AND month = '2026-10' AND state = 'closed'`), "October is not closed").toEqual([]);
});
