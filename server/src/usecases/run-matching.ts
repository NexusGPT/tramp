import { applyMatchingRun } from "@tramp/contracts";
import { withTransaction } from "../core/index.js";
import { matchMovements } from "../domain/matching/index.js";
import type { MatchList } from "../domain/matching/index.js";
import { jobEvent } from "../jobs/context.js";
import type { JobContext, RunTime } from "../jobs/context.js";
import { loadMatchingInputs } from "../jobs/matching-input.js";
import { proposalsOf, writeMatchingRun } from "../jobs/matching-write.js";
import type { MatchingWrites } from "../jobs/matching-write.js";

export interface MatchingOutcome extends MatchingWrites {
  entityId: string;
  organisationId: string;
  /** How many movements each list of the rules holds in this run. */
  counts: Record<MatchList, number>;
}

/**
 * One matching run of one entity (job.matching; run by server/src/jobs/, no route). In ONE transaction under a
 * per-entity lock, so two runs never interleave their writes: read every movement and document of the last 90 days
 * (C47), apply the rules (domain-matching), keep every person's decision (`applyMatchingRun`), write the result.
 * Then one event-log row naming the entity, with what changed.
 */
export async function runMatching(job: JobContext, input: { entityId: string; time: RunTime }): Promise<MatchingOutcome> {
  const { entityId, time } = input;
  const entity = await job.db.pool.query<{ organisation_id: string }>(`SELECT organisation_id FROM entity WHERE id = $1`, [entityId]);
  const organisationId = entity.rows[0]?.organisation_id;
  if (organisationId === undefined) throw new Error(`run-matching: no entity ${entityId}`);

  const { writes, counts, invalidDocuments } = await withTransaction(job.db, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`tramp.matching:${entityId}`]);
    const inputs = await loadMatchingInputs(client, entityId, time.today);
    const result = matchMovements(inputs.input);
    const plan = applyMatchingRun(inputs.pairs, proposalsOf(result), inputs.decided);
    const written = await writeMatchingRun(client, { entityId, time, result, inputs, plan });
    return { writes: written, counts: result.counts, invalidDocuments: inputs.invalidDocuments };
  });
  if (invalidDocuments.length > 0) {
    job.log("warn", "job.matching.unreadable_documents", { entityId, documentIds: invalidDocuments });
  }
  await jobEvent(job, {
    organisationId,
    action: "job.matching",
    recordId: entityId,
    at: time.now,
    detail: {
      sure: counts.sure,
      uncertain: counts.uncertain,
      pending: counts.pending,
      paidTwice: counts.paidTwice,
      noDocument: counts.noDocument,
      pairsAdded: writes.pairsAdded,
      pairsRemoved: writes.pairsRemoved,
      opened: writes.opened.length,
      closedByMatch: writes.closedByMatch,
      closedByReason: writes.closedByReason,
      duplicatesAdded: writes.duplicatesAdded,
    },
  });
  return { ...writes, entityId, organisationId, counts };
}
