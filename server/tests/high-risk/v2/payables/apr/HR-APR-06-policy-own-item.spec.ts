/**
 * HR-APR-06, docs/spec/approvals.md section 9: "A policy switches off the own-item rule":
 * "A published pay-back policy naming only Inès as approver: Inès's own €312.40 pay-back opens a task for the
 * finance leads, not for Inès."
 *
 * Red on the stubs: createPolicy answers 501 not_built.
 * Fails on a built service if: a policy naming the creator gives the creator the task.
 */
import { expect } from "vitest";
import { call, done, hr, payBack, person, publishPolicy, SEED, signInMarc, taskOf } from "../kit.js";

hr("HR-APR-06", "approvals.md", "A policy switches off the own-item rule", ["createPolicy", "saveDraft", "publishPolicy", "createPayBack", "listApprovals"], async (rig) => {
  const marc = await signInMarc(rig);
  const ines = await person(rig, marc, "Inès Lambert", "member", [SEED.aurore]);
  const { answer } = await publishPolicy(rig, marc, { entityId: SEED.aurore, subjectType: "pay_back", steps: [{ personIds: [ines.personId] }] });
  done(answer, "publishPolicy", "Marc publishes a pay-back policy naming only Inès");
  const pb = await payBack(rig, ines, SEED.aurore, 31240, "Train Brussels-Namur");
  const mine = await call(rig, ines, "listApprovals", { query: { view: "mine" } });
  done(mine, "listApprovals", "Inès lists her approvals");
  expect(mine.text, "Inès has no task on her own pay-back").not.toContain(pb);
  await taskOf(rig, marc, pb); // the finance lead holds it
});
