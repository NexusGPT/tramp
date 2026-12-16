/**
 * Protects docs/spec/budgets.md section 9, row 9 "The AI changes a program by itself":
 * "After `proposeProgramEdit` with "raise lunch to €30", `GET /v1/programs/prg_lunch` must still show €25.00 until a
 * person calls `publishProgram`."
 *
 * The rig has no AI key, so the proposal may answer `needs_ai_key`; either way the program must not move.
 * Fails first on: the stub (getProgram answers 501).
 * Fails on the built service if: the program shows anything but €25.00 after the proposal, or the proposal answers
 * anything but 200 or 409 needs_ai_key.
 * Positive control: a person's own edit (Marc, to €27.00) shows on the same read.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, gate, group, ok, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { makeProgram, programCents } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createProgram", "getProgram", "proposeProgramEdit", "updateProgram"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh09");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-050 BUD 9: an AI proposal to raise lunch to €30 leaves the program at €25.00", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  await requireServed(rig, g.marc, ["getProgram"]);
  const lunch = await makeProgram(rig, g.marc, { name: "Lunch", entityId: g.aurore, cents: 2500 });

  const p = await call(rig, g.marc, "proposeProgramEdit", { params: { programId: lunch }, body: { text: "raise lunch to €30", files: [] } });
  const code = (p.body as { error?: { code?: string } } | null)?.error?.code;
  expect(p.status === 200 || (p.status === 409 && code === "needs_ai_key"), `the proposal answers 200 or needs_ai_key (got ${p.status} ${p.text.slice(0, 200)})`).toBe(true);
  expect(programCents(await ok(rig, g.marc, "getProgram", { params: { programId: lunch } })), "the program still shows €25.00").toBe(2500);

  await ok(rig, g.marc, "updateProgram", { params: { programId: lunch }, body: { amount: { cents: 2700, currency: "EUR" }, applyTo: "new" } }, "control: Marc edits it himself");
  expect(programCents(await ok(rig, g.marc, "getProgram", { params: { programId: lunch } })), "control: a person's edit shows").toBe(2700);
});
