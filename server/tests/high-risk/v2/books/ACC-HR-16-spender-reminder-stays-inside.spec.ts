// Protects docs/spec/accounting-coding.md section 9, row 16: "An outside message leaves from this area".
/**
 * Row (area file): The spender reminder of ACC-42 goes to a supplier email; the test checks every notice of ACC-42 has
 * an internal person as recipient. Section 8: the reminder is a daily job through `notice`.
 * Fails first on: the stub service (updateCoding answers 501 not_built; the coding jobs do not exist yet).
 * Fails on the built service if: a reminder is addressed to the supplier of the line (its email or domain), or any
 * notice of this area has a recipient that is not a person of the organisation.
 * Positive control: the run writes at least one reminder notice for the waiting line, so "no outside recipient" is
 * measured on real notices. The mail sink receives nothing for the supplier's address.
 */
import { expect } from "vitest";
import { AURORE, MV_GARAGE, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, mailSent, people, runAreaJobs, seedCoding, seedLedgerField, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["updateCoding", "getAccountingSettings"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("acc16");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-016 ACC-HR-16 every spender reminder of the coding area goes to a person of the organisation, none to a supplier", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["updateCoding", "getAccountingSettings"]);
  seedLedgerField(rig);
  // a Garage Nordique line waiting for the spender for 6 days (the chase rhythm is 5 days)
  seedCoding(rig, { n: 1, entityId: AURORE, subjectId: MV_GARAGE, option: null, accountingDate: "2026-10-17" });
  const { marc } = await people(rig);
  expectStatus(await callOp(rig, "getAccountingSettings", { who: marc, params: { entityId: AURORE } }), 200, "the entity's accounting settings exist");
  const mailBefore = (await mailSent(rig)).length;

  for (const day of ["2026-11-17", "2026-11-18", "2026-11-23"]) await runAreaJobs(rig, "coding", { today: day, now: `${day}T08:00:00+01:00` });

  const notices = rig.sql(`SELECT recipient_kind, coalesce(recipient_person_id, ''), subject_id FROM notice WHERE organisation_id = '${ORG}' AND sent_by_area IN ('coding', 'accounting-coding')`);
  expect(notices.length, "control: the reminder job wrote at least one notice").toBeGreaterThan(0);
  const people_ = new Set(rig.sql(`SELECT id FROM person WHERE organisation_id = '${ORG}'`).map((r) => r[0]!));
  for (const [kind, personId] of notices) {
    expect(kind, "a coding-area notice is addressed to a person").toBe("person");
    expect(people_.has(personId!), `recipient ${personId} must be a person of the organisation`).toBe(true);
  }
  const newMail = (await mailSent(rig)).slice(mailBefore);
  expect(newMail.filter((m) => /garagenordique/i.test(m.to)), "no reminder reaches the supplier's mailbox").toEqual([]);
});
