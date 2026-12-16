/**
 * Protects docs/spec/budgets.md section 9, row 3 "Mapping a synced item rewrites the books":
 * "A movement of €480.00 with `coding.state = synced` and ledger 6130 is mapped to a 6140 line: its coding must still
 * read 6130 and the link must carry `budget_only = true`."
 *
 * The movement's coding and its ledger value are accounting-coding.md records, written as a synced coding would be.
 * Fails first on: the stub (mapToBudgetLine's line reads answer 501).
 * Fails on the built service if: the coding value changes, the coding leaves `synced`, or the link is not budget only.
 * Positive control: the mapping is accepted and its link points at the 6140 line.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { gate, group, insert, lit, ok, requireServed, RIG_TIMEOUT_MS, row, seedMovement, startSpendRig, TEST_TIMEOUT_MS, tid } from "./kit.js";
import { makeBudget } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["activateBudget", "createBudgetDraft", "editBudgetLines", "getBudgetLine", "listBudgetLines", "mapToBudgetLine"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh03");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-044 BUD 3: mapping a synced €480.00 movement to a 6140 line leaves its 6130 coding alone", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const mv = seedMovement(rig, 41, { entityId: g.aurore, date: "2026-11-06", direction: "out", cents: 48000, counterparty: "Delvaux Transport" });
  const coding = row("coding", { id: tid("cod", 1), organisationId: g.org, entityId: g.aurore, subjectType: "movement", subjectId: mv, state: "synced", source: "person", confidence: 1, accountingDate: "2026-11-06", readyByKind: "person", readyBy: g.marc.personId, readyAt: "2026-11-07T09:00:00+01:00", syncedAt: "2026-11-08T02:00:00+01:00", syncedHow: "port", syncRef: "tms-sync-1", vatPaid: null, vatRecoverable: null, recoverableShare: null, taxCategory: null, version: 1 });
  const ledger = row("coding_value", { id: tid("cv", 1), organisationId: g.org, codingId: tid("cod", 1), fieldId: null, optionId: null, text: "6130", flag: null, date: null, source: "person", confidence: 1, reason: null, readFrom: null, ruleId: null, setBy: g.marc.personId, setAt: "2026-11-07T09:00:00+01:00", aiOptionId: null, proposalId: null, outsideFilter: false });

  await requireServed(rig, g.marc, ["getBudgetLine", "listBudgetLines"]);
  insert(rig, coding, ledger);
  const b = await makeBudget(rig, g.marc, [{ key: "l6140", path: ["Centre Aurore", "6140 Fuel"], novemberCents: 100000 }]);

  await ok(rig, g.marc, "mapToBudgetLine", { body: { items: [{ subjectType: "movement", subjectId: mv }], lineId: b.line.l6140 } }, "control: Marc maps the movement to the 6140 line");
  const link = rig.sql(`SELECT budget_line_id, budget_only FROM budget_link WHERE subject_type = 'movement' AND subject_id = ${lit(mv)}`)[0];
  expect(link?.[0], "control: the link points at the 6140 line").toBe(b.line.l6140);
  expect(link?.[1], "the link is budget only").toBe("t");
  expect(rig.sql(`SELECT text FROM coding_value WHERE id = ${lit(tid("cv", 1))}`)[0]?.[0], "the coding still reads 6130").toBe("6130");
  expect(rig.sql(`SELECT state FROM coding WHERE id = ${lit(tid("cod", 1))}`)[0]?.[0], "the coding is still synced").toBe("synced");
  expect(Number(rig.sql(`SELECT count(*) FROM coding_value WHERE coding_id = ${lit(tid("cod", 1))}`)[0]?.[0]), "no coding value was added").toBe(1);
});
