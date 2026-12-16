/**
 * HR-APR-12, docs/spec/approvals.md section 9: "AI or a timeout approves money":
 * "Publishing a bill policy with an AI clearance or a 2-day timeout answers `invalid` naming the node."
 * Registry part 4: an outside AI tool never approves a bill.
 *
 * Red on the stubs: createPolicy answers 501 not_built.
 * Fails on a built service if: a bill policy publishes with a node that approves without a person.
 * Positive control: a plain require-approval tree publishes.
 */
import { expect } from "vitest";
import { call, done, hr, idOf, SEED, signInMarc } from "../kit.js";
import type { Rig, SignedIn } from "../kit.js";

async function tryPublish(rig: Rig, marc: SignedIn, node: Record<string, unknown>) {
  const created = await call(rig, marc, "createPolicy", { body: { entityId: SEED.aurore, subjectType: "bill", programId: null, startFrom: "empty" } });
  done(created, "createPolicy", "create a bill policy");
  const policyId = idOf(created.body, "approval_policy", "createPolicy");
  const baseVersion = (created.body as { current?: { number?: number } | null }).current?.number ?? null; // the version in force
  const draft = await call(rig, marc, "saveDraft", { params: { policyId }, body: { tree: { nodes: [{ id: "node-under-test", ...node }] }, baseVersion } });
  if (draft.status !== 200) return draft;
  return call(rig, marc, "publishPolicy", { params: { policyId }, body: { baseVersion, changeNote: "HR-APR-12" } });
}

hr("HR-APR-12", "approvals.md", "AI or a timeout approves money", ["createPolicy", "saveDraft", "publishPolicy"], async (rig) => {
  const marc = await signInMarc(rig);
  for (const [label, node] of [
    ["an AI clearance", { kind: "ai_clearance", onPass: "approve" }],
    ["a 2-day timeout that approves", { kind: "require_approval", mode: "require_all", approvers: [{ kind: "person", personId: marc.personId }], timeoutDays: 2, onTimeout: "approve" }],
  ] as const) {
    const a = await tryPublish(rig, marc, node);
    expect(a.status, `${label}: invalid (400); the service answered ${a.status} ${a.text.slice(0, 200)}`).toBe(400);
    expect(a.text, `${label}: the refusal names the node`).toContain("node-under-test");
  }
  const ok = await tryPublish(rig, marc, { kind: "require_approval", mode: "require_all", approvers: [{ kind: "person", personId: marc.personId }] });
  done(ok, "publishPolicy", "control: a plain require-approval tree publishes");
});
