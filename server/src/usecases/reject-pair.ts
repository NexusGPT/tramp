import { Pair } from "@tramp/contracts";
import type { MovementsApi } from "@tramp/contracts";
import type { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../core/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";
import { instant, loadMovement } from "./list-movements.js";
import type { Db, MovementRecord } from "./list-movements.js";
import { loadOpenItem } from "./set-reason.js";

const COLUMNS = `p.id, p.movement_id, p.document_id, p.rule, p.candidate_group, p.created_at, p.state, p.confirmed_by, p.confirmed_at`;

/** A stored pair as the contract's Pair. candidateGroup is ALWAYS written out, null when alone (the phone requires the key). */
export function toPair(r: Record<string, unknown>): Pair {
  return Pair.parse({
    id: r.id, movementId: r.movement_id, documentId: r.document_id, rule: r.rule, candidateGroup: r.candidate_group ?? null,
    createdAt: instant(r.created_at), state: r.state, confirmedBy: r.confirmed_by ?? null, confirmedAt: instant(r.confirmed_at),
  });
}

/** One pair inside the caller's scope (filtered in the query), or null. */
export async function loadPair(q: Db, session: Session, pairId: string, lock = false): Promise<Pair | null> {
  const r = await q.query(`SELECT ${COLUMNS} FROM pair p WHERE p.id = $1 AND p.entity_id = ANY($2::text[])${lock ? " FOR UPDATE" : ""}`, [pairId, session.entityIds]);
  return r.rows[0] ? toPair(r.rows[0] as Record<string, unknown>) : null;
}

export async function reloadPair(q: Db, session: Session, pairId: string): Promise<Pair> {
  const pair = await loadPair(q, session, pairId);
  if (pair === null) throw new ApiFailure("internal", `pair ${pairId} not found right after its write`);
  return pair;
}

/**
 * The uncertain pair of a person's tap, with its movement locked first (one tap at a time per payment), or
 * not_found. A pair that is no longer uncertain was decided in the meantime: conflict (CC11).
 */
export async function lockedUncertainPair(q: Db, session: Session, pairId: string): Promise<{ pair: Pair; movement: MovementRecord }> {
  const seen = await loadPair(q, session, pairId);
  if (seen === null) throw notFound();
  const movement = await loadMovement(q, session, seen.movementId, true);
  const pair = await loadPair(q, session, pairId, true);
  if (movement === null || pair === null) throw notFound();
  if (pair.state !== "uncertain") throw new ApiFailure("conflict", `this pair is already ${pair.state}`);
  return { pair, movement };
}

/** The SQL condition "this pair's whole candidate": the pair alone, or every pair of its candidateGroup on the movement. */
export const CANDIDATE_SQL = `movement_id = $1 AND (id = $2 OR (candidate_group IS NOT NULL AND candidate_group = $3))`;

/**
 * POST /v1/pairs/{pairId}/reject: Reject an uncertain pair; the payment waits again.
 * The whole candidate is rejected (contracts "## Matching runs": confirm or reject acts on a whole candidate); the
 * payment's open item stays as it was, so it counts again as a document row of Waiting once no candidate is left.
 */
export async function rejectPair(ctx: UseCaseContext, input: RouteInput<z.infer<typeof MovementsApi.PairParams>, undefined, undefined>): Promise<z.infer<typeof MovementsApi.RejectPairResponse>> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (c) => {
    const { pair } = await lockedUncertainPair(c, session, input.params.pairId);
    await c.query(
      `UPDATE pair SET state = 'rejected', confirmed_by = $4, confirmed_at = $5 WHERE ${CANDIDATE_SQL} AND state = 'uncertain' AND entity_id = ANY($6::text[])`,
      [pair.movementId, pair.id, pair.candidateGroup, session.personId, ctx.ports.clock.now(), session.entityIds],
    );
    return { pair: await reloadPair(c, session, pair.id), openItem: await loadOpenItem(c, session, pair.movementId) };
  });
}
