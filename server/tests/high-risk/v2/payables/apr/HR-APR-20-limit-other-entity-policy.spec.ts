/**
 * HR-APR-20, docs/spec/approvals.md section 9: "A spending limit's policy opens another entity's item to the wrong
 * approver": "A Lumen pay-back under a limit naming an Aurore policy is refused at save in budgets.md, and the engine
 * falls back to Lumen's pay-back policy: no Aurore-only member gets a task."
 *
 * Red on the stubs: createPolicy answers 501 not_built.
 * Fails on a built service if: a limit takes a policy of another entity, or an Aurore-only member gets a Lumen task.
 * Positive control: the Lumen pay-back has a flow (the finance lead sees it).
 */
import { expect } from "vitest";
import { call, done, flowOf, hr, money, payBack, publishPolicy, refused, SEED, SOFIA, signInCamille, signInMarc } from "../kit.js";

hr("HR-APR-20", "approvals.md", "A spending limit's policy opens another entity's item to the wrong approver", ["createPolicy", "saveDraft", "publishPolicy", "createLimit", "createPayBack", "listApprovals"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const sofia = await rig.signIn(SOFIA);
  const { policyId, answer } = await publishPolicy(rig, marc, { entityId: SEED.aurore, subjectType: "pay_back", steps: [{ personIds: [camille.personId] }] });
  done(answer, "publishPolicy", "an Aurore pay-back policy naming Camille");
  refused(await call(rig, marc, "createLimit", { body: { entityId: SEED.lumen, name: "Lumen travel", amount: money(50000), period: "month", memberIds: [sofia.personId], approvalPolicyId: policyId } }), "invalid", "a Lumen limit naming the Aurore policy");
  const pb = await payBack(rig, sofia, SEED.lumen, 4560, "Parking Namur");
  const camilleList = await call(rig, camille, "listApprovals", { query: { view: "mine" } });
  done(camilleList, "listApprovals", "Camille lists her approvals");
  expect(camilleList.text, "Camille (Aurore only) has no task on the Lumen pay-back").not.toContain(pb);
  expect(await flowOf(rig, marc, pb), "control: the pay-back has its flow").toMatch(/^aflw_/);
});
