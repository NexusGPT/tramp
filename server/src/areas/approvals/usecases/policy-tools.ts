import { z } from "zod";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { eligibleFor } from "../domain/rules.js";
import { subjectTypeOf, type SubjectRow } from "../domain/subjects.js";
import { nodesOf, type PolicyNode } from "../domain/tree.js";
import { fallbackGroup, namedBy, nodeApplies, type ResolveInput } from "../engine/resolve.js";
import { assistantsOf, peopleOf } from "../store/people.js";
import { callOf, parsed } from "./common.js";
import { policyAnswer } from "./policies.js";

/**
 * Two helpers of the policy screen: "Simplify" (rule-based: merges two steps in a row that name the same people and
 * no condition, drops an exact repeat) and "Test" (which steps a subject would get, and who would act, written
 * nowhere). Both read the draft, else the published version.
 */
const TestBody = z
  .object({
    subjectId: z.string().regex(/^[a-z][a-z0-9]{0,7}_[0-9a-z]{6,40}$/).optional(),
    amount: z.object({ cents: z.number().int().min(0), currency: z.string().length(3) }).strict().optional(),
    requesterId: z.string().regex(/^per_[0-9a-z]{6,40}$/).optional(),
    fields: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const same = (a: PolicyNode, b: PolicyNode) => JSON.stringify({ ...a, id: "" }) === JSON.stringify({ ...b, id: "" });

export async function suggestSimplerPolicy(ctx: UseCaseContext, policyId: string): Promise<{ id: string; suggestion: { nodes: PolicyNode[] }; changes: string[] }> {
  const { session, db } = callOf(ctx);
  const p = await policyAnswer(db.pool, session, policyId);
  const version = p.draft ?? p.current;
  if (version === null) throw new ApiFailure("conflict", "this policy has no version to simplify yet");
  const nodes = nodesOf(version.tree);
  const out: PolicyNode[] = [];
  const changes: string[] = [];
  for (const n of nodes) {
    const prev = out[out.length - 1];
    if (out.some((o) => same(o, n))) {
      changes.push(`step '${n.id}' repeats an earlier step: removed`);
      continue;
    }
    if (prev && prev.kind === "require_approval" && n.kind === "require_approval" && !prev.condition && !n.condition && prev.mode === "require_any" && n.mode === "require_any"
      && JSON.stringify(prev.approvers) === JSON.stringify(n.approvers)) {
      changes.push(`step '${n.id}' asks the same people as '${prev.id}' right after it: merged`);
      continue;
    }
    out.push(n);
  }
  return { id: policyId, suggestion: { nodes: out }, changes };
}

export async function testPolicy(ctx: UseCaseContext, policyId: string, rawBody: unknown) {
  const b = parsed(TestBody, rawBody, "body");
  const { session, db } = callOf(ctx);
  const p = await policyAnswer(db.pool, session, policyId);
  const version = p.draft ?? p.current;
  if (version === null) throw new ApiFailure("conflict", "this policy has no version to test yet");
  let row: SubjectRow | null = null;
  if (b.subjectId !== undefined) {
    const type = subjectTypeOf(p.policy.subjectType);
    if (type === undefined) throw new ApiFailure("not_built", `the subject type '${p.policy.subjectType}' is not registered yet (APR-02): test it with typed fields`);
    row = await type.load(db.pool, { organisationId: session.organisationId, subjectId: b.subjectId });
    if (row === null) throw new ApiFailure("not_found", "no such record");
  }
  const me = b.requesterId ?? session.personId;
  row ??= { id: "test", entityId: p.policy.entityId ?? session.entityIds[0] ?? "", amount: (b.amount ?? null) as SubjectRow["amount"], requesterId: me, creatorId: me, fields: b.fields ?? {} };
  const resolve: ResolveInput = { db: db.pool, organisationId: session.organisationId, row, subjectType: p.policy.subjectType, people: await peopleOf(db.pool, session.organisationId) };
  const assistants = await assistantsOf(db.pool, session.organisationId, row.requesterId);
  const steps = [];
  for (const node of nodesOf(version.tree)) {
    const applies = nodeApplies(node, resolve);
    let eligible: string[] | null = null;
    let problem: string | null = null;
    if (applies && (node.kind === "require_approval" || node.kind === "form")) {
      try {
        eligible = eligibleFor({ named: await namedBy(node.approvers, resolve), creatorId: row.creatorId, requesterId: row.requesterId, actsForRequester: assistants, fallback: await fallbackGroup(resolve) }).eligible;
      } catch (e) {
        problem = e instanceof Error ? e.message : String(e);
      }
    }
    steps.push({ nodeId: node.id, kind: node.kind, applies, eligible, problem });
  }
  return { id: policyId, versionId: version.id, steps };
}
