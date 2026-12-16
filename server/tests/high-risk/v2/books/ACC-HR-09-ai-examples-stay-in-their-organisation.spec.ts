// Protects docs/spec/accounting-coding.md section 9, row 9: "A client's name leaks to another customer's AI".
/**
 * Row (area file): An AI coding call for organisation A carries examples or feedback rows of organisation B; the test
 * reads the recorded call and must find none. Rule A13: AI calls read examples of the same organisation only.
 * Fails first on: the stub service (updateCoding answers 501 not_built).
 * Fails on the built service if: the example or feedback query of the AI call is not filtered on the organisation.
 * Positive control: the recorded call for A carries A's own feedback marker, so the call did read examples.
 * Reads: the AI port's recorded calls (portLog 'ai'): a handback until the AI port exposes its sink.
 */
import { expect } from "vitest";
import { AF_LEDGER, AURORE, AURORE_IBAN, MV_GARAGE, OPT, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, laneId, people, portDo, portLog, runAreaJobs, seedCoding, seedLedgerField, seedMovement, seedStore, seedV2, textOf, booksGate } from "./kit.js";
import { freshEmail } from "../../rig.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["updateCoding"]);

const MARK_A = "orgamarker1188";
const MARK_B = "orgbmarker7731";
let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc09");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-009 ACC-HR-09 an AI coding call of one organisation carries no example or feedback of another", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["updateCoding"]);
  // organisation B: its own field, a Garage Nordique line and a feedback note with B's marker
  const b = await rig.signUp({ email: freshEmail("orgb"), personName: "Other Owner", organisationName: "Other Group", firstEntityName: "Other Centre" });
  const orgB = b.me.organisation.id;
  const entB = b.me.entitiesInScope[0]!.id;
  seedV2(rig, "accounting_field", { id: laneId("af", 2), organisationId: orgB, entityId: null, kind: "ledger_account", origin: "tramp_only", externalRef: null, name: "Ledger account", displayName: null, helperText: null, type: "single_select", state: "active", aiEligible: true, position: 1, guidance: null, defaultOptionId: null, splittable: true, appears: null, lockedUntilFieldId: null });
  seedV2(rig, "field_option", { id: laneId("afo", 1), organisationId: orgB, fieldId: laneId("af", 2), code: "6100", name: "6100 Repairs", description: null, visible: true, externalRef: null, entityIds: [] });
  seedStore(rig, "movement", { id: laneId("mv", 2), entityId: entB, bankAccountIban: "BE00 0000 0000 0001", date: "2026-11-02", time: null, direction: "out", amount: { cents: 9900, currency: "EUR" }, counterparty: "Garage Nordique", counterpartyIban: null, reference: null, bankId: "TMB-B-1" });
  seedV2(rig, "coding", { id: laneId("cod", 9), organisationId: orgB, entityId: entB, subjectType: "movement", subjectId: laneId("mv", 2), state: "ready", source: "person", confidence: null, accountingDate: "2026-11-02", readyByKind: "person", readyBy: b.personId, readyAt: "2026-11-03T09:00:00+01:00", syncedAt: null, syncedHow: null, syncRef: null, vatPaid: null, vatRecoverable: null, recoverableShare: null, taxCategory: null, version: 1 });
  seedV2(rig, "coding_value", { id: laneId("cv", 9), organisationId: orgB, codingId: laneId("cod", 9), fieldId: laneId("af", 2), optionId: laneId("afo", 1), text: null, flag: null, date: null, source: "person", confidence: null, reason: null, readFrom: null, ruleId: null, setBy: b.personId, setAt: "2026-11-03T09:00:00+01:00", aiOptionId: null, proposalId: null, outsideFilter: false });
  seedV2(rig, "coding_feedback", { id: laneId("cfb", 9), organisationId: orgB, codingValueId: laneId("cv", 9), fromOptionId: null, toOptionId: laneId("afo", 1), note: `Garage Nordique is repairs ${MARK_B}`, personId: b.personId, createdAt: "2026-11-03T09:00:00+01:00" });

  // organisation A (the demo group): a line to code and its own feedback with A's marker
  seedLedgerField(rig);
  const a1 = seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, valueSource: "ai", option: OPT.o6040, confidence: 70 });
  const second = seedMovement(rig, { n: 3, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-05", cents: 21000, counterparty: "Garage Nordique" });
  seedCoding(rig, { n: 2, entityId: AURORE, subjectId: second, option: null });
  const { camille } = await people(rig);
  await portDo(rig, "ai", "answerWith", { fieldId: AF_LEDGER, optionId: OPT.o6120, confidence: 92, reason: "maintenance" });
  expectStatus(
    await callOp(rig, "updateCoding", { who: camille, params: { codingId: a1.codingId }, body: { values: { [AF_LEDGER]: { optionId: OPT.o6120 } }, feedbackNote: `Garage Nordique is maintenance ${MARK_A}`, version: 1 } }),
    200,
    "Camille corrects the AI with a note (A's feedback row)",
  );
  await runAreaJobs(rig, "coding", { today: "2026-11-17", now: "2026-11-17T11:00:00+01:00" });

  const calls = (await portLog<{ organisationId: string }>(rig, "ai")).filter((c) => c.organisationId === ORG);
  expect(calls.length, "control: at least one AI coding call was made for organisation A").toBeGreaterThan(0);
  expect(calls.some((c) => textOf(c).includes(MARK_A)), "control: A's call carries A's own feedback").toBe(true);
  for (const c of calls) {
    expect(textOf(c), "an AI call for A must carry nothing of organisation B").not.toContain(MARK_B);
    expect(textOf(c), "nor B's ids").not.toContain(orgB);
  }
});
