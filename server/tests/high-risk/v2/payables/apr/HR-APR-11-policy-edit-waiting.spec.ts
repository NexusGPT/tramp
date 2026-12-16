/**
 * HR-APR-11, docs/spec/approvals.md section 9: "A policy edit changes a waiting item":
 * "Marc publishes version 2 removing step 2 while the Delvaux bill waits at step 2; the bill still needs step 2."
 *
 * Red on the stubs: createPolicy answers 501 not_built.
 * Fails on a built service if: a new policy version is applied to an item already waiting.
 * Positive control: Marc's step-2 approval then moves it to to_pay.
 */
import { expect } from "vitest";
import { approveV1, done, getBill, hr, publishPolicy, SEED, signInCamille, signInMarc } from "../kit.js";

hr("HR-APR-11", "approvals.md", "A policy edit changes a waiting item", ["createPolicy", "saveDraft", "publishPolicy"], async (rig) => {
  const camille = await signInCamille(rig);
  const marc = await signInMarc(rig);
  done(await approveV1(rig, camille, SEED.bill.delvaux), "approveBill", "Camille approves step 1; Delvaux waits at step 2");
  const { answer } = await publishPolicy(rig, marc, { entityId: SEED.aurore, subjectType: "bill", steps: [{ personIds: [camille.personId] }] });
  done(answer, "publishPolicy", "Marc publishes a one-step bill policy");
  const bill = await getBill(rig, camille, SEED.bill.delvaux);
  expect([bill.stage, bill.approval.currentStep, bill.approval.stepsTotal], "the bill still needs step 2").toEqual(["to_approve", 2, 2]);
  done(await approveV1(rig, marc, SEED.bill.delvaux), "approveBill", "control: Marc approves step 2");
  expect((await getBill(rig, camille, SEED.bill.delvaux)).stage, "control: to_pay").toBe("to_pay");
});
