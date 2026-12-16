/**
 * Protects docs/spec/expenses.md section 9, row H6 "A card's new holder sees the old holder's expenses":
 * "Card 4421 moves from Lucas to Emma on 17 Nov: Emma's list holds no expense dated before 17 Nov."
 *
 * The card is a `bank_card` row (expenses.md section 5; no contract schema yet, so written to its store); Marc moves it
 * with `updateCard`. Emma lists her own expenses and the card's expenses.
 * Fails first on: the stub (listCards answers 501).
 * Fails on the built service if: Emma's list (mine, or filtered on the card) holds Lucas's expense of 10 Nov.
 * Positive controls: Emma's list holds her own card expense of 17 Nov; Lucas still sees his expense of 10 Nov.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { expenseRow, gate, group, insert, insertStore, ok, person, requireServed, RIG_TIMEOUT_MS, seedMovement, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import type { Rig } from "./kit.js";

const GATE = gate(["listCards", "listExpenses", "updateCard"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("exph06");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

type List = { items: Array<{ id: string }> };

GATE.it("TESTS-MONEY-SPEND-006 EXP H6: after card 4421 moves to Emma on 17 Nov, Emma sees none of Lucas's earlier expenses", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lucas = await person(rig, g.marc, "Lucas Martin", "member", [g.aurore]);
  const emma = await person(rig, g.marc, "Emma Claes", "member", [g.aurore]);
  // A card id is `bc_` (contracts/src/v2 expense.bankCardId, as expenses.md section 5 writes it).
  const card = tid("bc", 1);
  const old = seedMovement(rig, 9, { entityId: g.aurore, date: "2026-11-10", direction: "out", cents: 4520, counterparty: "Total Energies" });
  const fresh = seedMovement(rig, 10, { entityId: g.aurore, date: "2026-11-17", direction: "out", cents: 1850, counterparty: "Verdalia" });
  const rows = [expenseRow(7, g.org, old, lucas.personId, { bankCardId: card }), expenseRow(8, g.org, fresh, emma.personId, { bankCardId: card })];

  await requireServed(rig, g.marc, ["listCards", "listExpenses"]);
  const iban = rig.sql(`SELECT bank_accounts->0->>'iban' FROM entity WHERE id = '${g.aurore}'`)[0]![0]!;
  insertStore(rig, "bank_card", { id: card, organisation_id: g.org, entity_id: g.aurore, bank_account_iban: iban, last4: "4421", holder_person_id: lucas.personId, program_id: null, first_seen_on: "2026-10-01", last_seen_on: "2026-11-17" });
  const [oldId, freshId] = insert(rig, ...rows);
  await ok(rig, g.marc, "updateCard", { params: { cardId: card }, body: { holderPersonId: emma.personId, spendLimitId: null } }, "Marc gives card 4421 to Emma");

  const mine = await ok<List>(rig, emma, "listExpenses", { query: { mine: true } }, "Emma lists her expenses");
  const byCard = await ok<List>(rig, emma, "listExpenses", { query: { cardId: card } }, "Emma lists the card's expenses");
  for (const [label, list] of [["mine", mine], ["card 4421", byCard]] as const) {
    expect(list.items.map((e) => e.id), `Emma's list (${label}) holds Lucas's 10 Nov expense`).not.toContain(oldId);
  }
  expect(mine.items.map((e) => e.id), "control: Emma's own 17 Nov expense is listed").toContain(freshId);
  const lucasList = await ok<List>(rig, lucas, "listExpenses", { query: { mine: true } }, "Lucas lists his expenses");
  expect(lucasList.items.map((e) => e.id), "control: Lucas keeps his 10 Nov expense").toContain(oldId);
});
