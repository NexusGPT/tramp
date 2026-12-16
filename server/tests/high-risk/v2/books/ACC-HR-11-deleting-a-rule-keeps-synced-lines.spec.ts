// Protects docs/spec/accounting-coding.md section 9, row 11: "Deleting a rule changes the books".
/**
 * Row (area file): Deleting "Prolinea phone" clears 6123 on a synced line; must leave the 9 synced lines unchanged.
 * Rule A8: deleting a rule clears its values only on lines that are neither ready nor synced.
 * Fails first on: the stub service (createRule, deleteRule answer 501 not_built).
 * Fails on the built service if: the delete clears every value carrying the rule id, whatever the line's state.
 * Positive control: the one open line coded by the rule loses 6123, and the answer counts 1 line cleared.
 * Arrangement: the rule is created by its own request (body = the 5.5 fields in camelCase); the 10 lines carry its id.
 */
import { expect } from "vitest";
import { AF_LEDGER, AURORE, OPT, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, ledgerOptionOf, movementsOf, people, seedCoding, seedLedgerField, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["createRule", "deleteRule"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc11");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-011 ACC-HR-11 deleting a rule leaves its 9 synced lines unchanged and clears only the open one", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["createRule", "deleteRule"]);
  seedLedgerField(rig);
  const { marc } = await people(rig);
  const created = await callOp(rig, "createRule", {
    who: marc,
    body: { entityId: AURORE, kind: "advanced", name: "Prolinea phone", conditions: [{ field: "counterparty", operator: "contains", value: "Prolinea" }], outputs: [{ fieldId: AF_LEDGER, optionId: OPT.o6123 }], markReady: false, appliesTo: ["movement"] },
  });
  expectStatus(created, 201, "Marc creates the rule Prolinea phone");
  const ruleId = (created.body as { id: string }).id;

  const mvs = movementsOf(rig, AURORE, 10);
  const synced = mvs.slice(0, 9).map((mv, i) => seedCoding(rig, { n: 10 + i, entityId: AURORE, subjectId: mv, state: "synced", valueSource: "rule", ruleId, option: OPT.o6123 }));
  const open = seedCoding(rig, { n: 30, entityId: AURORE, subjectId: mvs[9]!, state: "to_review", valueSource: "rule", ruleId, option: OPT.o6123 });

  const del = await callOp(rig, "deleteRule", { who: marc, params: { ruleId } });
  expectStatus(del, 200, "Marc deletes the rule");
  expect(ledgerOptionOf(rig, open.codingId), "control: the open line loses the rule's 6123").not.toBe(OPT.o6123);
  const cleared = Object.entries((del.body ?? {}) as Record<string, unknown>).find(([k, v]) => /clear/i.test(k) && typeof v === "number")?.[1];
  expect(cleared, `control: the answer counts the one line cleared (${del.text.slice(0, 200)})`).toBe(1);
  for (const s of synced) expect(ledgerOptionOf(rig, s.codingId), `synced line ${s.codingId} keeps 6123`).toBe(OPT.o6123);
});
