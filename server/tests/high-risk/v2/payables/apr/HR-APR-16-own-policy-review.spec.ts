/**
 * HR-APR-16, docs/spec/approvals.md section 9: "A person reviews their own policy change":
 * "Marc's change to the bill policy waits for review; Marc's review answers `not_allowed`."
 *
 * Red on the stubs: updateApprovalSettings answers 501 not_built.
 * Fails on a built service if: the author of a policy change can review it.
 * Positive control: Paul (a second finance lead) reviews it.
 */
import { expect } from "vitest";
import { call, done, hr, objects, person, publishPolicy, refused, SEED, signInMarc } from "../kit.js";

hr("HR-APR-16", "approvals.md", "A person reviews their own policy change", ["updateApprovalSettings", "createPolicy", "saveDraft", "publishPolicy", "listPolicyVersions", "reviewPolicyChange"], async (rig) => {
  const marc = await signInMarc(rig);
  done(await call(rig, marc, "updateApprovalSettings", { body: { policyChangeReview: true } }), "updateApprovalSettings", "Marc turns on review of policy changes");
  const paul = await person(rig, marc, "Paul Renard", "finance_lead", "organisation");
  const { policyId, answer } = await publishPolicy(rig, marc, { entityId: SEED.aurore, subjectType: "bill", steps: [{ personIds: [paul.personId] }] });
  expect(answer.text, "Marc's change waits for review").toContain("waiting_review");
  const versions = await call(rig, marc, "listPolicyVersions", { params: { policyId } });
  done(versions, "listPolicyVersions", "list the versions");
  const versionId = objects(versions.body, (o) => o.state === "waiting_review" || o.status === "waiting_review").map((o) => (o.id ?? o.versionId) as string)[0];
  expect(versionId, "the waiting version is listed").toBeDefined();
  const review = (who: typeof marc) => call(rig, who, "reviewPolicyChange", { params: { policyId, versionId: versionId! }, body: { verdict: "approve", note: "checked" } });
  refused(await review(marc), "not_allowed", "Marc reviews his own change");
  done(await review(paul), "reviewPolicyChange", "control: Paul reviews it");
});
