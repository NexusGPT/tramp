import { z } from "zod";
import { notFound } from "../../../core/index.js";
import type { Session, UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { areaId } from "../domain/constants.js";
import { START_NAMES, STARTS, type StartName } from "../domain/defaults.js";
import type { Q } from "../domain/subjects.js";
import { entityPolicy, insertPolicy, insertVersion, policiesOf, policyById, versionsOf, type Policy, type PolicyVersion } from "../store/policies.js";
import { callOf, parsed, withTransaction } from "./common.js";

/**
 * The policies of APR-01 and APR-03: one per entity and subject type (a second create answers the same policy), a
 * starting tree from the defaults, and the policy's current (published) version and its draft.
 */
const ENT = z.string().regex(/^ent_[0-9a-z]{6,40}$/);
const CreateBody = z
  .object({ entityId: ENT.nullable(), subjectType: z.string().regex(/^[a-z][a-z_]{1,39}$/), programId: z.string().regex(/^[a-z][a-z0-9]{0,7}_[0-9a-z]{6,40}$/).nullable().default(null), startFrom: z.enum(START_NAMES as [StartName, ...StartName[]]).default("empty"), name: z.string().min(1).max(120).optional() })
  .strict()
  .refine((b) => b.entityId !== null || b.programId !== null, { message: "an entity's policy names its entity; a policy for a program names the program", path: ["entityId"] });
const CopyBody = z.object({ entityIds: z.array(ENT).min(1).max(50) }).strict();
const ListQuery = z.object({ entityId: ENT.optional() }).strict();

export interface PolicyAnswer {
  id: string;
  policy: Policy;
  current: PolicyVersion | null;
  draft: PolicyVersion | null;
}
const label = (t: string) => t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export async function policyAnswer(db: Q, session: Session, policyId: string): Promise<PolicyAnswer> {
  const policy = await policyById(db, session.organisationId, policyId);
  if (policy === null || (policy.entityId !== null && !session.entityIds.includes(policy.entityId))) throw notFound();
  const versions = await versionsOf(db, session.organisationId, policyId);
  const current = versions.find((v) => v.id === policy.currentVersionId) ?? null;
  const draft = [...versions].reverse().find((v) => v.state === "draft" || v.state === "waiting_review") ?? null;
  return { id: policy.id, policy, current, draft };
}

export async function listPolicies(ctx: UseCaseContext, rawQuery: unknown): Promise<{ items: PolicyAnswer[] }> {
  const q = parsed(ListQuery, rawQuery, "query");
  const { session, db } = callOf(ctx);
  const scope = q.entityId === undefined ? session.entityIds : session.entityIds.filter((e) => e === q.entityId);
  const items: PolicyAnswer[] = [];
  for (const p of await policiesOf(db.pool, session.organisationId, scope)) items.push(await policyAnswer(db.pool, session, p.id));
  return { items };
}

/** A new draft of `tree` on the policy, numbered after its last version. */
export async function newDraft(db: Q, session: Session, policyId: string, tree: unknown): Promise<PolicyVersion> {
  const versions = await versionsOf(db, session.organisationId, policyId);
  const v: PolicyVersion = { id: areaId("version"), organisationId: session.organisationId, policyId, number: Math.max(0, ...versions.map((x) => x.number)) + 1, tree, state: "draft", writtenBy: session.personId, publishedAt: null, reviewedBy: null, changeNote: null };
  await insertVersion(db, v);
  return v;
}

async function createIn(db: Q, session: Session, b: { entityId: string | null; subjectType: string; programId: string | null; startFrom: StartName; name?: string }): Promise<string> {
  // An entity outside the caller's scope answers the body of a missing record, before anything is written.
  if (b.entityId !== null && !session.entityIds.includes(b.entityId)) throw notFound();
  if (b.entityId !== null && b.programId === null) {
    await db.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`approval-policy:${session.organisationId}:${b.entityId}:${b.subjectType}`]);
    const existing = await entityPolicy(db, session.organisationId, b.entityId, b.subjectType);
    if (existing !== null) return existing.id;
  }
  const entity = b.entityId === null ? null : ((await db.query<{ name: string }>(`SELECT name FROM entity WHERE id = $1 AND organisation_id = $2`, [b.entityId, session.organisationId])).rows[0]?.name ?? null);
  const policy: Policy = {
    id: areaId("policy"), organisationId: session.organisationId, purpose: b.programId === null ? "entity" : "named", entityId: b.entityId, subjectType: b.subjectType,
    name: b.name ?? `${label(b.subjectType)} ${entity ?? "program"}`, currentVersionId: null, isDefault: false, createdBy: session.personId,
  };
  await insertPolicy(db, policy);
  if (b.startFrom !== "empty") await newDraft(db, session, policy.id, STARTS[b.startFrom]);
  return policy.id;
}

export async function createPolicy(ctx: UseCaseContext, rawBody: unknown): Promise<PolicyAnswer> {
  const b = parsed(CreateBody, rawBody, "body");
  if (b.startFrom === "version_1_bill_rule" && b.subjectType !== "bill") throw new ApiFailure("invalid", "version 1's rule is for bills only", { fields: [{ path: "/body/startFrom", problem: "version 1's rule is for bills only" }] });
  const { session, db } = callOf(ctx);
  const id = await withTransaction(db, (client) => createIn(client, session, b));
  return policyAnswer(db.pool, session, id);
}

export async function getPolicy(ctx: UseCaseContext, policyId: string): Promise<PolicyAnswer> {
  const { session, db } = callOf(ctx);
  return policyAnswer(db.pool, session, policyId);
}

/** Copies the policy's current tree, as a draft, to the same subject type's policy of each entity. */
export async function copyPolicy(ctx: UseCaseContext, policyId: string, rawBody: unknown): Promise<{ id: string; copies: Array<{ entityId: string; policyId: string; draftId: string }> }> {
  const b = parsed(CopyBody, rawBody, "body");
  const { session, db } = callOf(ctx);
  if (b.entityIds.some((e) => !session.entityIds.includes(e))) throw notFound();
  const source = await policyAnswer(db.pool, session, policyId);
  const tree = (source.current ?? source.draft)?.tree;
  if (tree === undefined) throw new ApiFailure("conflict", "this policy has no version to copy yet");
  const copies = await withTransaction(db, async (client) => {
    const out: Array<{ entityId: string; policyId: string; draftId: string }> = [];
    for (const entityId of b.entityIds) {
      const target = await createIn(client, session, { entityId, subjectType: source.policy.subjectType, programId: null, startFrom: "empty" });
      out.push({ entityId, policyId: target, draftId: (await newDraft(client, session, target, tree)).id });
    }
    return out;
  });
  return { id: policyId, copies };
}
