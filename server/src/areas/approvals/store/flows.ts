import type { V2 } from "@tramp/contracts";
import type { Q } from "../domain/subjects.js";

/**
 * approval_flow and approval_task (0003) as this part reads and writes them. Every query names the organisation
 * (tenant scope); a scope check on entities is the caller's (usecases/scope.ts).
 */
export type FlowState = V2.ApprovalFlow["state"];
export type TaskState = V2.ApprovalTask["state"];
export type Flow = Omit<V2.ApprovalFlow, "mode"> & { mode: V2.ApprovalFlow["mode"] };
export type Task = V2.ApprovalTask;

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v));
const day = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

const FLOW_COLS = `id, organisation_id, entity_id, subject_type, subject_id, policy_version_id, round::int AS round, state, mode, requester_id,
  creator_id, amount_cents::text AS amount_cents, amount_currency, budget_snapshot, submitted_at, decided_at`;
type FlowDb = Record<string, unknown>;
function flowOf(r: FlowDb): Flow {
  return {
    id: String(r.id), organisationId: String(r.organisation_id), entityId: String(r.entity_id), subjectType: String(r.subject_type), subjectId: String(r.subject_id),
    policyVersionId: String(r.policy_version_id), round: Number(r.round), state: r.state as FlowState, mode: r.mode as Flow["mode"],
    requesterId: String(r.requester_id), creatorId: String(r.creator_id),
    amount: r.amount_cents === null ? null : ({ cents: Number(r.amount_cents), currency: String(r.amount_currency) } as V2.Money),
    budgetSnapshot: (r.budget_snapshot ?? null) as Flow["budgetSnapshot"], submittedAt: iso(r.submitted_at) as string, decidedAt: iso(r.decided_at),
  };
}
const TASK_COLS = `id, organisation_id, flow_id, node_id, position::int AS position, kind, min_count::int AS min_count, eligible_ids, owner_id, deadline,
  on_overdue, overdue_handled_at, timeout_at, state, escalated_at, waits_for, ai_findings, outside`;
function taskOf(r: FlowDb): Task {
  return {
    id: String(r.id), organisationId: String(r.organisation_id), flowId: String(r.flow_id), nodeId: String(r.node_id), position: Number(r.position), kind: String(r.kind),
    minCount: r.min_count === null ? null : Number(r.min_count), eligibleIds: (r.eligible_ids as string[]) ?? [], ownerId: (r.owner_id as string | null) ?? null,
    deadline: day(r.deadline), onOverdue: (r.on_overdue as Task["onOverdue"]) ?? null, overdueHandledAt: iso(r.overdue_handled_at), timeoutAt: day(r.timeout_at),
    state: r.state as TaskState, escalatedAt: iso(r.escalated_at), waitsFor: (r.waits_for as string | null) ?? null,
    aiFindings: (r.ai_findings ?? null) as Task["aiFindings"], outside: (r.outside ?? null) as Task["outside"],
  };
}

export async function flowById(db: Q, organisationId: string, flowId: string, lock = false): Promise<Flow | null> {
  const r = await db.query(`SELECT ${FLOW_COLS} FROM approval_flow WHERE id = $1 AND organisation_id = $2${lock ? " FOR UPDATE" : ""}`, [flowId, organisationId]);
  return r.rows[0] ? flowOf(r.rows[0]) : null;
}
/** The latest flow of a subject (the highest round), whatever its state. */
export async function flowOfSubject(db: Q, organisationId: string, subjectType: string, subjectId: string): Promise<Flow | null> {
  const r = await db.query(`SELECT ${FLOW_COLS} FROM approval_flow WHERE organisation_id = $1 AND subject_type = $2 AND subject_id = $3 ORDER BY round DESC, submitted_at DESC LIMIT 1`, [organisationId, subjectType, subjectId]);
  return r.rows[0] ? flowOf(r.rows[0]) : null;
}
export async function flowsWhere(db: Q, organisationId: string, where: string, values: unknown[]): Promise<Flow[]> {
  const r = await db.query(`SELECT ${FLOW_COLS} FROM approval_flow WHERE organisation_id = $1 AND (${where}) ORDER BY submitted_at, id`, [organisationId, ...values]);
  return r.rows.map(flowOf);
}
export async function tasksOf(db: Q, organisationId: string, flowIds: readonly string[]): Promise<Task[]> {
  if (flowIds.length === 0) return [];
  const r = await db.query(`SELECT ${TASK_COLS} FROM approval_task WHERE organisation_id = $1 AND flow_id = ANY($2::text[]) ORDER BY flow_id, position, id`, [organisationId, flowIds]);
  return r.rows.map(taskOf);
}

export async function insertFlow(db: Q, f: Flow): Promise<void> {
  await db.query(
    `INSERT INTO approval_flow (id, organisation_id, entity_id, subject_type, subject_id, policy_version_id, round, state, mode, requester_id, creator_id,
       amount_cents, amount_currency, budget_snapshot, submitted_at, decided_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [f.id, f.organisationId, f.entityId, f.subjectType, f.subjectId, f.policyVersionId, f.round, f.state, f.mode, f.requesterId, f.creatorId,
      f.amount?.cents ?? null, f.amount?.currency ?? null, f.budgetSnapshot === null ? null : JSON.stringify(f.budgetSnapshot), f.submittedAt, f.decidedAt],
  );
}
export async function insertTask(db: Q, t: Task): Promise<void> {
  await db.query(
    `INSERT INTO approval_task (id, organisation_id, flow_id, node_id, position, kind, min_count, eligible_ids, owner_id, deadline, on_overdue, timeout_at, state, waits_for, outside)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::text[],$9,$10,$11,$12,$13,$14,$15)`,
    [t.id, t.organisationId, t.flowId, t.nodeId, t.position, t.kind, t.minCount, t.eligibleIds, t.ownerId, t.deadline, t.onOverdue, t.timeoutAt, t.state, t.waitsFor, t.outside === null ? null : JSON.stringify(t.outside)],
  );
}
export async function setFlow(db: Q, flowId: string, patch: { state?: FlowState; mode?: Flow["mode"]; round?: number; decidedAt?: string | null }): Promise<void> {
  await db.query(
    `UPDATE approval_flow SET state = coalesce($2, state), mode = coalesce($3, mode), round = coalesce($4, round),
       decided_at = CASE WHEN $5::boolean THEN $6::timestamptz ELSE decided_at END WHERE id = $1`,
    [flowId, patch.state ?? null, patch.mode ?? null, patch.round ?? null, patch.decidedAt !== undefined, patch.decidedAt ?? null],
  );
}
export async function setTask(db: Q, taskId: string, patch: { state?: TaskState; eligibleIds?: string[]; ownerId?: string | null; outside?: unknown }): Promise<void> {
  await db.query(
    `UPDATE approval_task SET state = coalesce($2, state), eligible_ids = coalesce($3::text[], eligible_ids),
       owner_id = CASE WHEN $4::boolean THEN $5 ELSE owner_id END, outside = CASE WHEN $6::boolean THEN $7::jsonb ELSE outside END WHERE id = $1`,
    [taskId, patch.state ?? null, patch.eligibleIds ?? null, patch.ownerId !== undefined, patch.ownerId ?? null, patch.outside !== undefined, patch.outside === undefined ? null : JSON.stringify(patch.outside)],
  );
}
