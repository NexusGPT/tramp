/**
 * Protects docs/spec/budgets.md section 9, row 10 "A program edit silently raises every limit":
 * "A member calling `PATCH /v1/programs/prg_lunch` with `applyTo: all` must get `not_allowed`; a finance lead's call
 * must write one event per changed limit."
 *
 * The program has two limits linked to it.
 * Fails first on: the stub (getProgram answers 501).
 * Fails on the built service if: Camille's edit is accepted; Marc's edit writes no event naming a changed limit, or
 * more than one per limit.
 * Positive control: Marc's edit is accepted (200).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, countOf, expectCode, gate, group, lit, ok, person, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { makeLimit, makeProgram } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createLimit", "createProgram", "getLimit", "getProgram", "linkLimitsToProgram", "updateProgram"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh10");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-051 BUD 10: a member cannot apply a program edit to all limits; a finance lead's edit logs one event per limit", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lina = await person(rig, g.marc, "Lina Vermeulen", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["getProgram", "getLimit"]);
  const lunch = await makeProgram(rig, g.marc, { name: "Lunch", entityId: g.aurore, cents: 2500 });
  const limits = [
    await makeLimit(rig, g.marc, { name: "Lunch Lina", entityId: g.aurore, cents: 2500, memberIds: [lina.personId], ownerId: g.marc.personId }),
    await makeLimit(rig, g.marc, { name: "Lunch Camille", entityId: g.aurore, cents: 2500, memberIds: [g.camille.personId], ownerId: g.marc.personId }),
  ];
  await ok(rig, g.marc, "linkLimitsToProgram", { params: { programId: lunch }, body: { limitIds: limits, keepOwnSettings: false } }, "link both limits to the program");
  const eventsOf = (id: string) => countOf(rig, `SELECT count(*) FROM event_log e WHERE row_to_json(e)::text LIKE ${lit(`%${id}%`)}`);
  const before = limits.map(eventsOf);

  expectCode(await call(rig, g.camille, "updateProgram", { params: { programId: lunch }, body: { amount: { cents: 3000, currency: "EUR" }, applyTo: "all" } }), "not_allowed", "Camille edits the program for all limits");
  expect(limits.map(eventsOf), "Camille's try writes no limit event").toEqual(before);

  await ok(rig, g.marc, "updateProgram", { params: { programId: lunch }, body: { amount: { cents: 3000, currency: "EUR" }, applyTo: "all" } }, "control: Marc edits it for all limits");
  expect(limits.map((id, i) => eventsOf(id) - before[i]!), "one event per changed limit").toEqual([1, 1]);
});
