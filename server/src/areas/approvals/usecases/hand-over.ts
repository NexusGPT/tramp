import type pg from "pg";
import { ApiFailure } from "../../../ports/http.js";
import { eligibleFor } from "../domain/rules.js";
import { fallbackGroup } from "../engine/resolve.js";
import { flowById, setTask, tasksOf } from "../store/flows.js";
import { assistantsOf, peopleOf } from "../store/people.js";

export interface HandOverInput {
  organisationId: string;
  fromPersonId: string;
  toPersonId: string | null;
  tx: unknown;
}

/**
 * `approvals.handOver` of the area port (docs/CORE-SEAMS-V2.md: deactivatePeople, svc-security-roles), written in the
 * caller's transaction (`tx`, its client): each open task of the person (waiting, on a pending flow, run by the
 * engine) loses the person and gains the named person, or the step's fallback (rule 15) when none is named. The
 * item's requester and creator, and whoever acts for the requester, never join (eligibleFor); a task left with
 * nobody named takes the fallback. Version 1's bill chain is left to version 1's own rules (an inactive person
 * approves nothing there). Decided tasks keep their people. Answers how many tasks moved.
 */
export async function handOver(input: HandOverInput): Promise<{ moved: number }> {
  const tx = input.tx as pg.PoolClient | null;
  if (tx === null || typeof tx !== "object" || typeof (tx as { query?: unknown }).query !== "function") {
    throw new ApiFailure("internal", "handOver runs in the caller's transaction: pass its client as tx");
  }
  const org = input.organisationId;
  const from = input.fromPersonId;
  const open = await tx.query<{ id: string; flow_id: string }>(
    `SELECT t.id, t.flow_id FROM approval_task t JOIN approval_flow f ON f.id = t.flow_id
      WHERE t.organisation_id = $1 AND $2 = ANY(t.eligible_ids) AND t.state = 'waiting' AND f.state = 'pending' AND t.node_id NOT LIKE 'version-1-step-%'
      ORDER BY t.flow_id, t.position FOR UPDATE OF t`,
    [org, from],
  );
  if (open.rows.length === 0) return { moved: 0 };
  const people = await peopleOf(tx, org);
  let moved = 0;
  for (const row of open.rows) {
    const flow = await flowById(tx, org, row.flow_id);
    const task = flow === null ? undefined : (await tasksOf(tx, org, [flow.id])).find((t) => t.id === row.id);
    if (flow === null || task === undefined) continue;
    const subject = { id: flow.subjectId, entityId: flow.entityId, amount: flow.amount, requesterId: flow.requesterId, creatorId: flow.creatorId, fields: {} };
    const fallback = (await fallbackGroup({ db: tx, organisationId: org, row: subject, subjectType: flow.subjectType, people })).filter((id) => id !== from);
    const rest = task.eligibleIds.filter((id) => id !== from);
    const named = input.toPersonId !== null ? [...rest, input.toPersonId] : [...rest, ...fallback];
    const actsForRequester = await assistantsOf(tx, org, flow.requesterId);
    const eligible = eligibleFor({ named, creatorId: flow.creatorId, requesterId: flow.requesterId, actsForRequester, fallback }).eligible.filter((id) => id !== from);
    const owner = task.ownerId === from ? (input.toPersonId !== null && eligible.includes(input.toPersonId) ? input.toPersonId : null) : task.ownerId;
    await setTask(tx, task.id, { eligibleIds: eligible, ownerId: owner });
    moved += 1;
  }
  return { moved };
}
