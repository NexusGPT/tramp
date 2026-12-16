import type { V2 } from "@tramp/contracts";
import { withTransaction, type CoreDatabase } from "../../../core/index.js";
import type { Session } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { subjectTypeOf, type Q, type SubjectRow } from "../domain/subjects.js";
import { openFlow } from "../engine/open.js";
import { flowOfSubject } from "../store/flows.js";
import { defaultVersion, policyById, versionById, versionInForce, type PolicyVersion } from "../store/policies.js";
import { syncBills } from "./common.js";
import { tellSubject } from "./tell-subject.js";
import { afterCommit } from "./after-commit.js";

/**
 * The `approvals` port (server/src/ports/v2 AreaPorts): an area opens the ONE flow of its subject at submission
 * (rule 10: a second open flow answers conflict) and reads its state. The flow is approved at once when no step of
 * the policy applies (svc-bills-pay's payment release reads "approved" synchronously then). Bills open in version 1
 * (submitBill): for a bill this adopts it and answers its flow.
 */
export interface Clock {
  now(): string;
  today(): string;
}
export interface SubmitInput {
  session: Session;
  subjectType: string;
  subjectId: string;
  entityId: string;
  amount: V2.Money | null;
  /** svc-pay-backs (docs/CORE-SEAMS-V2.md): the payee and the person who submitted or raised this round; neither approves it. */
  requesterPersonId?: string;
  creatorPersonId?: string;
}

/** A person the subject names at submit: a person of the organisation, else invalid naming the field. */
async function passedPerson(db: Q, organisationId: string, value: unknown, field: "requesterPersonId" | "creatorPersonId"): Promise<string | null> {
  if (value === undefined || value === null) return null;
  const known = typeof value === "string" ? await db.query(`SELECT 1 FROM person WHERE id = $1 AND organisation_id = $2`, [value, organisationId]) : null;
  if (known === null || (known.rowCount ?? 0) === 0) throw new ApiFailure("invalid", `${field} is not a person of the organisation`, { fields: [{ path: `/${field}`, problem: "not a person of the organisation" }] });
  return value as string;
}

/** Rule 16: the spending limit's policy, the program's, the entity's (in force now), the type's default. */
async function policyFor(db: Q, session: Session, subjectType: string, row: SubjectRow, limitId: string | null, programId: string | null, now: string): Promise<PolicyVersion> {
  const named = async (table: "spend_limit" | "spend_program", id: string | null) => {
    if (id === null) return null;
    const r = await db.query<{ approval_policy_id: string | null }>(`SELECT approval_policy_id FROM ${table} WHERE id = $1 AND organisation_id = $2`, [id, session.organisationId]);
    const policyId = r.rows[0]?.approval_policy_id ?? null;
    const policy = policyId === null ? null : await policyById(db, session.organisationId, policyId);
    // A policy of another entity never applies (HR-APR-20): the engine falls back.
    if (policy === null || policy.currentVersionId === null || (policy.entityId !== null && policy.entityId !== row.entityId)) return null;
    return versionById(db, session.organisationId, policy.currentVersionId);
  };
  return (await named("spend_limit", limitId)) ?? (await named("spend_program", programId))
    ?? (await versionInForce(db, session.organisationId, row.entityId, subjectType, now)) ?? defaultVersion(db, session.organisationId, subjectType, session.personId);
}

export async function submitSubject(db: CoreDatabase, clock: Clock, input: SubmitInput): Promise<{ flowId: string; state: string }> {
  const { session, subjectType, subjectId } = input;
  if (!session.entityIds.includes(input.entityId)) throw new ApiFailure("not_found", "no such record");
  const now = clock.now();
  const opened = await withTransaction(db, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`approval-subject:${subjectType}:${subjectId}`]);
    if (subjectType === "bill") {
      await syncBills(client, session, now, [subjectId]);
      const f = await flowOfSubject(client, session.organisationId, "bill", subjectId);
      if (f === null) throw new ApiFailure("conflict", "this bill is not waiting for approval (submit it first)");
      return { flowId: f.id, state: f.state };
    }
    const latest = await flowOfSubject(client, session.organisationId, subjectType, subjectId);
    if (latest !== null && latest.state === "pending") throw new ApiFailure("conflict", "this item already has an open approval (rule 10)");
    const type = subjectTypeOf(subjectType);
    const loaded = type ? await type.load(client, { organisationId: session.organisationId, subjectId }) : null;
    if (type && loaded === null) throw new ApiFailure("not_found", "no such record");
    // A type no area has declared yet (APR-02): the caller is its requester and creator, as it submits it.
    const base: SubjectRow = loaded ?? { id: subjectId, entityId: input.entityId, amount: input.amount, requesterId: session.personId, creatorId: session.personId, fields: {} };
    // The payee and the creator the subject passes win over what its row says: each step is fixed without them (eligibleFor).
    const requesterId = (await passedPerson(client, session.organisationId, input.requesterPersonId, "requesterPersonId")) ?? base.requesterId;
    const creatorId = (await passedPerson(client, session.organisationId, input.creatorPersonId, "creatorPersonId")) ?? base.creatorId;
    const row: SubjectRow = { ...base, requesterId, creatorId };
    if (row.entityId !== input.entityId) throw new ApiFailure("invalid", "the subject's entity is not the entity named", { fields: [{ path: "/entityId", problem: "not the subject's entity" }] });
    const version = await policyFor(client, session, subjectType, row, type?.limit?.(row) ?? null, type?.program?.(row) ?? null, now);
    const { flow } = await openFlow(client, { organisationId: session.organisationId, subjectType, row, version, round: (latest?.round ?? 0) + 1, now, today: clock.today() });
    if (flow.state === "approved") await tellSubject(client, { organisationId: session.organisationId, personId: session.personId, subjectType, subjectId, flowState: "approved", round: flow.round, flowId: flow.id, entityId: flow.entityId, at: now });
    return { flowId: flow.id, state: flow.state };
  });
  await afterCommit(db, now, subjectId);
  return opened;
}

/** The state of the subject's latest flow, or null (no flow: nothing was submitted, or release is off). */
export async function stateOfSubject(db: Q, input: { subjectType: string; subjectId: string }): Promise<{ flowId: string; state: string } | null> {
  const r = await db.query<{ id: string; state: string }>(`SELECT id, state FROM approval_flow WHERE subject_type = $1 AND subject_id = $2 ORDER BY round DESC, submitted_at DESC LIMIT 1`, [input.subjectType, input.subjectId]);
  const f = r.rows[0];
  return f ? { flowId: f.id, state: f.state } : null;
}
