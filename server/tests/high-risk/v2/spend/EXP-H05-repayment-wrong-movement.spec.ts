/**
 * Protects docs/spec/expenses.md section 9, row H5 "A repayment closes on the wrong movement":
 * "Repayment €39.99, reference `+++123/4567/89012+++`: an incoming €39.99 with another reference leaves it
 * `awaiting_payment`; an incoming €30.00 with the reference makes it `partly_paid` with €9.99 left."
 *
 * The repayment (owned by reimbursements.md) asks Lucas to pay back €39.99 of a card expense; the bank read brings in
 * two movements on Aurore's account; the area jobs match them.
 * Fails first on: the stub (listRepayments answers 501).
 * Fails on the built service if: the €39.99 with another reference closes or touches the repayment; the €30.00 with
 * the reference does not make it `partly_paid`; the linked amount is not €30.00 (so €9.99 left).
 * Positive control: the €30.00 movement with the right reference is linked (the matcher runs).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { expenseRow, gate, group, insert, ok, person, requireServed, RIG_TIMEOUT_MS, row, runAreaJobs, seedMovement, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["listRepayments", "v2-pay-backs"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("exph05");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

type Repayment = { id: string; state: string; movementIds: string[] };

GATE.it("TESTS-MONEY-SPEND-005 EXP H5: a €39.99 repayment closes only on its own reference, and €30.00 leaves €9.99", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lucas = await person(rig, g.marc, "Lucas Martin", "member", [g.aurore]);
  const card = seedMovement(rig, 6, { entityId: g.aurore, date: "2026-11-05", direction: "out", cents: 3999, counterparty: "Bol.com" });
  const iban = rig.sql(`SELECT bank_accounts->0->>'iban' FROM entity WHERE id = '${g.aurore}'`)[0]![0]!;
  const rows = [
    expenseRow(6, g.org, card, lucas.personId, { state: "repayment_requested" }),
    row("repayment", { id: tid("rpy", 1), organisationId: g.org, entityId: g.aurore, originType: "movement", originId: card, personId: lucas.personId, amount: { cents: 3999, currency: "EUR" }, reason: "Personal purchase on the company card", state: "awaiting_payment", structuredReference: "123456789012", toIban: iban, movementIds: [], attempts: 0, syncState: null }),
  ];

  await requireServed(rig, g.marc, ["listRepayments"]);
  const [, rpyId] = insert(rig, ...rows);
  const repayment = async () => {
    const list = await ok<{ items: Repayment[] }>(rig, g.marc, "listRepayments", { query: { personId: lucas.personId } }, "list Lucas's repayments");
    const r = list.items.find((x) => x.id === rpyId);
    expect(r, "the repayment is listed").toBeDefined();
    return r!;
  };

  const wrong = seedMovement(rig, 7, { entityId: g.aurore, date: "2026-11-16", direction: "in", cents: 3999, counterparty: "Lucas Martin", reference: "+++999/9999/99999+++" });
  await runAreaJobs(rig, "pay-backs", "2026-11-17");
  const afterWrong = await repayment();
  expect(afterWrong.state, "the same amount with another reference leaves it waiting").toBe("awaiting_payment");
  expect(afterWrong.movementIds, "the wrong movement is not linked").not.toContain(wrong);

  const part = seedMovement(rig, 8, { entityId: g.aurore, date: "2026-11-17", direction: "in", cents: 3000, counterparty: "Lucas Martin", reference: "+++123/4567/89012+++" });
  await runAreaJobs(rig, "pay-backs", "2026-11-17");
  const afterPart = await repayment();
  expect(afterPart.state, "€30.00 with the reference makes it partly paid").toBe("partly_paid");
  expect(afterPart.movementIds, "control: the right movement is linked, and only it").toEqual([part]);
  const linked = Number(rig.sql(`SELECT coalesce(sum(amount_cents), 0) FROM movement WHERE id = ANY(ARRAY['${afterPart.movementIds.join("','")}'])`)[0]![0]);
  expect(3999 - linked, "€9.99 is left to pay").toBe(999);
});
