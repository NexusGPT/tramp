import { z } from "zod";
import type { Session, UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { MONEY_SUBJECTS } from "../domain/constants.js";
import { treeProblems, type TreeProblem } from "../domain/tree.js";
import type { Q } from "../domain/subjects.js";
import { policyById, setCurrentVersion, setVersion, versionById, versionsOf, type PolicyVersion } from "../store/policies.js";
import { callOf, parsed, withTransaction } from "./common.js";
import { newDraft, policyAnswer, type PolicyAnswer } from "./policies.js";
import { settingsOf } from "./settings.js";
import { noteWriter, writersOf } from "../store/writers.js";

/**
 * Drafts, publishing and review of a policy (APR-01, rule 9, rule 11). `baseVersion` is the number of the published
 * version the editor started from; another number answers conflict, so two editors who both pin a version never
 * overwrite each other. Null pins none (the seeded policies are in force, and the money-test kit sends null). A tree with a problem answers invalid naming the node (HR-APR-12). With "a change to a payment policy
 * needs a second admin" on (approval settings), a money subject's publish waits for another person's review.
 */
const SaveBody = z.object({ tree: z.unknown(), baseVersion: z.number().int().min(0).nullable() }).strict();
const PublishBody = z.object({ baseVersion: z.number().int().min(0).nullable(), changeNote: z.string().trim().max(500).nullable().default(null) }).strict();
const ReviewBody = z.object({ verdict: z.enum(["approve", "refuse"]), note: z.string().trim().max(500).nullable().default(null) }).strict();

function invalidTree(problems: TreeProblem[]): ApiFailure {
  return new ApiFailure("invalid", `the policy tree has ${problems.length} problem(s): ${problems.map((p) => p.problem).join("; ")}`, { fields: problems });
}
async function lockedPolicy(db: Q, session: Session, policyId: string, baseVersion: number | null) {
  const policy = await policyById(db, session.organisationId, policyId, true);
  // another company of the organisation answers the body of a missing record (the path resolver is the first line)
  if (policy === null || (policy.entityId !== null && !session.entityIds.includes(policy.entityId))) throw new ApiFailure("not_found", "no such record");
  const versions = await versionsOf(db, session.organisationId, policyId);
  const current = versions.find((v) => v.id === policy.currentVersionId) ?? null;
  // null only for a policy's first draft (nothing in force yet); after that the editor names the version in force (round 4)
  if ((current?.number ?? null) !== baseVersion) throw new ApiFailure("conflict", `the policy changed since you opened it: its published version is ${current?.number ?? "none"}, not ${baseVersion ?? "none"}`);
  const waiting = versions.find((v) => v.state === "waiting_review") ?? null;
  return { policy, current, waiting, draft: [...versions].reverse().find((v) => v.state === "draft") ?? null };
}

export async function saveDraft(ctx: UseCaseContext, policyId: string, rawBody: unknown): Promise<PolicyAnswer> {
  const b = parsed(SaveBody, rawBody, "body");
  const { session, db, now } = callOf(ctx);
  await withTransaction(db, async (client) => {
    const { policy, draft } = await lockedPolicy(client, session, policyId, b.baseVersion);
    const problems = treeProblems(b.tree, policy.subjectType);
    if (problems.length > 0) throw invalidTree(problems);
    if (draft === null) return newDraft(client, session, policyId, b.tree);
    await setVersion(client, draft.id, { tree: b.tree });
    // the editor becomes one of the version's writers (store/writers.ts): never its reviewer
    await noteWriter(client, { organisationId: session.organisationId, versionId: draft.id, personId: session.personId, at: now, what: "edited" });
  });
  return policyAnswer(db.pool, session, policyId);
}

async function publishVersion(db: Q, policyId: string, current: PolicyVersion | null, v: PolicyVersion, now: string, reviewedBy: string | null, changeNote: string | null): Promise<void> {
  if (current !== null) await setVersion(db, current.id, { state: "replaced" });
  await setVersion(db, v.id, { state: "published", publishedAt: now, ...(reviewedBy ? { reviewedBy } : {}), ...(changeNote !== null ? { changeNote } : {}) });
  await setCurrentVersion(db, policyId, v.id);
}

export async function publishPolicy(ctx: UseCaseContext, policyId: string, rawBody: unknown): Promise<PolicyAnswer & { state: string }> {
  const b = parsed(PublishBody, rawBody, "body");
  const { session, db, now } = callOf(ctx);
  const state = await withTransaction(db, async (client) => {
    const { policy, current, draft, waiting } = await lockedPolicy(client, session, policyId, b.baseVersion);
    if (draft === null) throw new ApiFailure("conflict", "this policy has no draft to publish");
    // approvals.md section 5: one waiting_review per policy (section 6: conflict, a change already waits)
    if (waiting !== null) throw new ApiFailure("conflict", `a change already waits for review on this policy (version ${waiting.number})`);
    const problems = treeProblems(draft.tree, policy.subjectType);
    if (problems.length > 0) throw invalidTree(problems);
    // "A change to a payment policy needs a second admin" (W8): the version waits for another person's review.
    if ((await settingsOf(client, session.organisationId)).policyChangeReview && MONEY_SUBJECTS.has(policy.subjectType)) {
      await setVersion(client, draft.id, { state: "waiting_review", changeNote: b.changeNote });
      await noteWriter(client, { organisationId: session.organisationId, versionId: draft.id, personId: session.personId, at: now, what: "sent_for_review" });
      return "waiting_review";
    }
    await publishVersion(client, policyId, current, draft, now, null, b.changeNote);
    return "published";
  });
  return { ...(await policyAnswer(db.pool, session, policyId)), state };
}

export async function listPolicyVersions(ctx: UseCaseContext, policyId: string): Promise<{ items: PolicyVersion[] }> {
  const { session, db } = callOf(ctx);
  await policyAnswer(db.pool, session, policyId);
  return { items: await versionsOf(db.pool, session.organisationId, policyId) };
}

/** A second admin reviews a waiting change: never one of its writers, the first one, an editor or its sender (HR-APR-16). */
export async function reviewPolicyChange(ctx: UseCaseContext, policyId: string, versionId: string, rawBody: unknown): Promise<PolicyAnswer> {
  const b = parsed(ReviewBody, rawBody, "body");
  const { session, db, now } = callOf(ctx);
  await withTransaction(db, async (client) => {
    const v = await versionById(client, session.organisationId, versionId);
    if (v === null || v.policyId !== policyId) throw new ApiFailure("not_found", "no such record");
    const owner = await policyById(client, session.organisationId, policyId);
    if (owner === null || (owner.entityId !== null && !session.entityIds.includes(owner.entityId))) throw new ApiFailure("not_found", "no such record");
    const writers = await writersOf(client, { organisationId: session.organisationId, versionId: v.id, firstWriter: v.writtenBy });
    if (writers.has(session.personId)) throw new ApiFailure("not_allowed", "a person never reviews a policy change they wrote or edited");
    if (v.state !== "waiting_review") throw new ApiFailure("conflict", `this version is ${v.state}, not waiting for review`);
    if (b.verdict === "refuse") return setVersion(client, v.id, { state: "refused", reviewedBy: session.personId, changeNote: b.note });
    const policy = await policyById(client, session.organisationId, policyId, true);
    const current = policy?.currentVersionId ? await versionById(client, session.organisationId, policy.currentVersionId) : null;
    return publishVersion(client, policyId, current, v, now, session.personId, b.note);
  });
  return policyAnswer(db.pool, session, policyId);
}
