/**
 * Protects docs/spec/budgets.md section 9, row 15 "A client's name leaves in an AI call" (`[proposed]`):
 * "The AI proposal request body sent to the AI port in the test must contain no person's email address; names of
 * programs and suppliers are allowed."
 *
 * Every call of the contract's ai port (areaPort("ai").propose) is recorded while Marc asks for a program proposal
 * whose limits name people with email addresses. With no AI key the proposal answers `needs_ai_key` and nothing may
 * leave; with a key, what leaves holds no email.
 * Fails first on: the stub (getProgram answers 501).
 * Fails on the built service if: any recorded AI call holds an email address.
 * Positive control: the program and its members exist (the people's emails are on record to leak).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { call, EMAIL_PATTERN, gate, group, ok, person, recordPort, requireServed, RIG_TIMEOUT_MS, startSpendRig, TEST_TIMEOUT_MS } from "./kit.js";
import { makeLimit, makeProgram } from "./budgets.js";
import type { Rig } from "./kit.js";

const GATE = gate(["createLimit", "createProgram", "getProgram", "linkLimitsToProgram", "proposeProgramEdit"]);
let rig: Rig;
beforeAll(async () => {
  if (GATE.skip) return;
  rig = await startSpendRig("budh15");
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

GATE.it("TESTS-MONEY-SPEND-056 BUD 15: no person's email address is in what the program proposal sends to the AI", { timeout: TEST_TIMEOUT_MS }, async () => {
  const g = await group(rig);
  const lina = await person(rig, g.marc, "Lina Vermeulen", "member", [g.aurore]);
  await requireServed(rig, g.marc, ["getProgram"]);
  const lunch = await makeProgram(rig, g.marc, { name: "Lunch", entityId: g.aurore, cents: 2500 });
  const limit = await makeLimit(rig, g.marc, { name: "Lunch Lina", entityId: g.aurore, cents: 2500, memberIds: [lina.personId], ownerId: g.marc.personId });
  await ok(rig, g.marc, "linkLimitsToProgram", { params: { programId: lunch }, body: { limitIds: [limit], keepOwnSettings: false } }, "control: Lina's limit joins the program");
  expect(lina.me.person.email, "control: Lina has an email on record").toMatch(EMAIL_PATTERN);

  const calls = recordPort("ai", "propose");
  await call(rig, g.marc, "proposeProgramEdit", { params: { programId: lunch }, body: { text: `raise lunch to €30 for everyone, including ${lina.me.person.name}`, files: [] } });
  const sent = JSON.stringify(calls);
  expect(EMAIL_PATTERN.test(sent) ? sent.match(EMAIL_PATTERN)?.[0] : null, "an email address in the AI call").toBeNull();
});
