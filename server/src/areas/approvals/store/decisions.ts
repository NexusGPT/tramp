import { newId } from "../../../core/index.js";
import type { Q } from "../domain/subjects.js";

/**
 * The decisions on a flow's tasks: rows of the extended `approval` table (approvals.md section 5, 0004): subject,
 * flow, task, round, on_behalf_of. Version 1's columns stay as they are: `step` is 1 or 2 (a task after the second
 * counts as 2; `task_id` names the exact task), `bill_id` only for a bill's approve or reject, the two verdicts version
 * 1 reads (an ask for changes on a bill keeps bill_id null; an exception on a bill is written as approved).
 */
export type Verdict = "approved" | "rejected" | "changes_requested";
export interface Decision {
  taskId: string;
  flowId: string;
  personId: string;
  /** The approver the person acted for: themselves, or the person whose delegate they are (rule 13). */
  onBehalfOf: string;
  verdict: Verdict;
  round: number;
  reason: string | null;
  asException: boolean;
  at: string;
}
export interface DecisionPlace {
  organisationId: string;
  entityId: string;
  subjectType: string;
  subjectId: string;
  position: number;
  /** A bill's warnings the person saw (version 1's warnings_shown). */
  warningsShown?: readonly string[];
}

export async function writeDecision(db: Q, place: DecisionPlace, d: Decision): Promise<void> {
  const verdict = d.verdict === "approved" && d.asException && place.subjectType !== "bill" ? "approved_as_exception" : d.verdict;
  await db.query(
    `INSERT INTO approval (id, entity_id, bill_id, person_id, step, verdict, reason, warnings_shown, at, reset, subject_type, subject_id, flow_id, task_id, source, on_behalf_of, round)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $15::text[], $8, false, $9, $10, $11, $12, 'person', $13, $14)`,
    [newId("approval"), place.entityId, place.subjectType === "bill" && d.verdict !== "changes_requested" ? place.subjectId : null, d.personId, place.position === 0 ? 1 : 2, verdict, d.reason, d.at,
      place.subjectType, place.subjectId, d.flowId, d.taskId, d.onBehalfOf, d.round, [...(place.warningsShown ?? [])]],
  );
}

/** Every live decision on these tasks, oldest first (a version 1 reset row is left out). */
export async function decisionsOf(db: Q, organisationId: string, taskIds: readonly string[]): Promise<Decision[]> {
  if (taskIds.length === 0) return [];
  const r = await db.query<{ task_id: string; flow_id: string; person_id: string; on_behalf_of: string | null; verdict: string; round: number; reason: string | null; at: Date | string }>(
    `SELECT a.task_id, a.flow_id, a.person_id, a.on_behalf_of, a.verdict, a.round, a.reason, a.at FROM approval a JOIN approval_task t ON t.id = a.task_id
     WHERE t.organisation_id = $1 AND a.task_id = ANY($2::text[]) AND a.reset = false ORDER BY a.at, a.id`,
    [organisationId, taskIds],
  );
  return r.rows.map((x) => ({
    taskId: x.task_id, flowId: x.flow_id, personId: x.person_id, onBehalfOf: x.on_behalf_of ?? x.person_id, round: Number(x.round), reason: x.reason,
    verdict: (x.verdict === "approved_as_exception" ? "approved" : x.verdict) as Verdict, asException: x.verdict === "approved_as_exception",
    at: x.at instanceof Date ? x.at.toISOString() : String(x.at),
  }));
}
