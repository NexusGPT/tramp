import type { MatchingRunPlan, ProposedCandidate } from "@tramp/contracts";
import type pg from "pg";
import { newId } from "../core/index.js";
import { randomBody } from "../core/ids.js";
import type { MatchResult } from "../domain/matching/index.js";
import type { RunTime } from "./context.js";
import { sharedFields } from "./duplicate-fields.js";
import type { MatchingInputs } from "./matching-input.js";

/** What one matching run changed (the job.matching event row carries these counts). */
export interface MatchingWrites {
  pairsAdded: number;
  pairsRemoved: number;
  /** Open items this run created; `pending` = no document at all (the notice "document missing" goes out). */
  opened: Array<{ movementId: string; kind: "pending" | "uncertain" }>;
  closedByMatch: number;
  closedByReason: number;
  duplicatesAdded: number;
}

/** The rules' sure and uncertain items as candidates: a group is ONE candidate; several documents are one each. */
export function proposalsOf(result: MatchResult): ProposedCandidate[] {
  const out: ProposedCandidate[] = [];
  for (const i of result.lists.sure) if (i.link !== null) out.push({ movementId: i.movementId, documentIds: [i.link], state: "sure", rule: i.rule });
  for (const i of result.lists.uncertain) {
    if (i.reason === "group") out.push({ movementId: i.movementId, documentIds: i.candidates, state: "uncertain", rule: i.rule });
    else for (const d of i.candidates) out.push({ movementId: i.movementId, documentIds: [d], state: "uncertain", rule: i.rule });
  }
  return out;
}

const REASON_CODE = { "own account transfer": "own_transfer", "bank fee": "bank_fee" } as const;

/**
 * Writes exactly the plan of `applyMatchingRun`, then the records of docs/CONTRACT.md "Results → records". Runs in
 * the caller's transaction. Never touches a movement a person decided; never removes a person's pair.
 */
export async function writeMatchingRun(
  client: pg.PoolClient,
  a: { entityId: string; time: RunTime; result: MatchResult; inputs: MatchingInputs; plan: MatchingRunPlan },
): Promise<MatchingWrites> {
  const { entityId, time, result, inputs, plan } = a;
  const free = (movementId: string) => !inputs.decided.has(movementId);
  const w: MatchingWrites = { pairsAdded: 0, pairsRemoved: 0, opened: [], closedByMatch: 0, closedByReason: 0, duplicatesAdded: 0 };

  // A movement a person decided keeps every pair it has: the run only ever proposes, never cleans up after a person.
  const movementOf = new Map(inputs.pairs.map((p) => [p.id, p.movementId]));
  const remove = plan.remove.filter((id) => free(movementOf.get(id) ?? ""));
  if (remove.length > 0) {
    const del = await client.query(`DELETE FROM pair WHERE entity_id = $1 AND id = ANY($2::text[]) AND state IN ('sure', 'uncertain')`, [entityId, remove]);
    w.pairsRemoved = del.rowCount ?? 0;
  }
  for (const c of plan.add) {
    const group = c.documentIds.length > 1 ? `grp_${randomBody(20)}` : null;
    for (const documentId of c.documentIds) {
      await client.query(
        `INSERT INTO pair (id, entity_id, movement_id, document_id, rule, state, candidate_group, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [newId("pair"), entityId, c.movementId, documentId, c.rule, c.state, group, time.now],
      );
      w.pairsAdded += 1;
    }
  }
  const kept = new Set(plan.keep);
  const live = [...plan.add, ...inputs.pairs.filter((p) => kept.has(p.id)).map((p) => ({ movementId: p.movementId, state: p.state }))];
  const sure = new Set(live.filter((p) => p.state === "sure").map((p) => p.movementId));
  const withCandidate = new Set(live.filter((p) => p.state === "uncertain").map((p) => p.movementId));

  if (sure.size > 0) {
    const closed = await client.query(
      `UPDATE open_item SET state = 'closed', closed_at = $3, closed_by = 'match'
        WHERE entity_id = $1 AND movement_id = ANY($2::text[]) AND state IN ('waiting', 'late', 'handed_over')`,
      [entityId, [...sure], time.now],
    );
    w.closedByMatch = closed.rowCount ?? 0;
  }

  const toOpen: Array<{ movementId: string; kind: "pending" | "uncertain" }> = [];
  // "money came in": no supplier document is owed for incoming money, so no To do item (seed hand-back 3).
  for (const i of result.lists.pending) if (i.rule !== "money came in" && free(i.movementId)) toOpen.push({ movementId: i.movementId, kind: "pending" });
  for (const i of result.lists.uncertain) {
    if (free(i.movementId)) toOpen.push({ movementId: i.movementId, kind: withCandidate.has(i.movementId) ? "uncertain" : "pending" });
  }
  for (const i of result.lists.paidTwice) {
    const first = i.link === null ? undefined : inputs.movements.get(i.link);
    const second = inputs.movements.get(i.movementId);
    if (!free(i.movementId) || first === undefined || second === undefined) continue;
    const shared = sharedFields(first, second);
    if (shared.length < 2) {
      toOpen.push({ movementId: i.movementId, kind: "pending" }); // too little in common to call it a repeat: a person looks
      continue;
    }
    const dup = await client.query(
      `INSERT INTO duplicate (id, entity_id, first_movement_id, second_movement_id, shared_fields)
       SELECT $1, $2, $3, $4, $5::text[] WHERE NOT EXISTS (SELECT 1 FROM duplicate WHERE entity_id = $2 AND second_movement_id = $4)`,
      [newId("duplicate"), entityId, first.id, second.id, shared],
    );
    w.duplicatesAdded += dup.rowCount ?? 0;
  }
  for (const o of toOpen) {
    const ins = await client.query(
      `INSERT INTO open_item (id, entity_id, movement_id, state, opened_on) VALUES ($1, $2, $3, 'waiting', $4) ON CONFLICT (movement_id) DO NOTHING`,
      [newId("open_item"), entityId, o.movementId, time.today],
    );
    if ((ins.rowCount ?? 0) > 0) w.opened.push(o);
  }
  for (const i of result.lists.noDocument) {
    const code = i.reason === "own account transfer" || i.reason === "bank fee" ? REASON_CODE[i.reason] : null;
    if (code === null || !free(i.movementId)) continue;
    const ins = await client.query(
      `INSERT INTO open_item (id, entity_id, movement_id, state, opened_on, reason_code, reason_set_at, closed_at, closed_by)
       VALUES ($1, $2, $3, 'closed', $4, $5, $6, $6, 'reason') ON CONFLICT (movement_id) DO NOTHING`,
      [newId("open_item"), entityId, i.movementId, time.today, code, time.now],
    );
    w.closedByReason += ins.rowCount ?? 0;
  }
  return w;
}
