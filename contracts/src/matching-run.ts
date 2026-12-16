import type { Pair } from "./stores.js";

/**
 * Two invariants of the pairs a matching run writes (docs/CONTRACT.md "## Matching runs"):
 *
 * 1. A PERSON'S DECISION WINS. A confirmed or rejected pair is never changed or removed by a run; a movement with
 *    a confirmed pair (or closed by a reason a person approved) gets no new proposal; a (movement, document) a
 *    person rejected is never proposed again, and a group candidate holding it is dropped whole.
 * 2. ONE MOVEMENT, COUNTED ONCE. However many uncertain candidates a movement has, it is ONE row of Waiting
 *    (shared number 1), with the movement's amount.
 *
 * The rules themselves (domain-matching) recompute from scratch and know nothing of decisions; the run's writer
 * (jobs, run-matching) passes their output through `applyMatchingRun` and writes exactly its answer.
 */

type PairLike = Pick<Pair, "id" | "movementId" | "documentId" | "state" | "candidateGroup">;

/** One proposal of a run: one document, or a group of 2 or 3 documents that together make the amount. */
export interface ProposedCandidate {
  movementId: string;
  documentIds: readonly string[];
  state: "sure" | "uncertain";
  rule: string;
}

export interface MatchingRunPlan {
  /** Existing pairs left as they are (every person's decision, and tramp's pairs the run proposed again). */
  keep: string[];
  /** Existing pairs of tramp (sure or uncertain) the run no longer proposes. */
  remove: string[];
  /** New candidates to write as pairs (a group: one pair per document, sharing one candidateGroup). */
  add: ProposedCandidate[];
}

const isPersonDecision = (p: PairLike): boolean => p.state === "confirmed" || p.state === "rejected";
const pairKey = (movementId: string, documentId: string): string => `${movementId}\u0000${documentId}`;
const candidateKey = (c: { movementId: string; documentIds: readonly string[]; state: string }): string =>
  `${c.movementId}\u0000${c.state}\u0000${[...c.documentIds].sort().join(",")}`;

/** The candidates the existing tramp pairs form: a candidateGroup is one candidate, a lone pair is one. */
function existingCandidates(pairs: readonly PairLike[]): Array<{ key: string; pairIds: string[] }> {
  const groups = new Map<string, PairLike[]>();
  const out: Array<{ key: string; pairIds: string[] }> = [];
  for (const p of pairs) {
    if (p.candidateGroup === null) {
      out.push({ key: candidateKey({ movementId: p.movementId, documentIds: [p.documentId], state: p.state }), pairIds: [p.id] });
    } else {
      groups.set(p.candidateGroup, [...(groups.get(p.candidateGroup) ?? []), p]);
    }
  }
  for (const members of groups.values()) {
    const first = members[0];
    if (first === undefined) continue;
    out.push({
      key: candidateKey({ movementId: first.movementId, documentIds: members.map((m) => m.documentId), state: first.state }),
      pairIds: members.map((m) => m.id),
    });
  }
  return out;
}

/**
 * The writes of one run. `decidedMovementIds` = movements whose open item a person closed by an approved
 * reason (a confirmed pair decides its movement by itself).
 */
export function applyMatchingRun(
  existing: readonly PairLike[],
  proposed: readonly ProposedCandidate[],
  decidedMovementIds: ReadonlySet<string> = new Set(),
): MatchingRunPlan {
  const decisions = existing.filter(isPersonDecision);
  const decided = new Set(decidedMovementIds);
  for (const p of decisions) if (p.state === "confirmed") decided.add(p.movementId);
  const rejected = new Set(decisions.filter((p) => p.state === "rejected").map((p) => pairKey(p.movementId, p.documentId)));

  const wanted = proposed.filter(
    (c) => !decided.has(c.movementId) && c.documentIds.every((d) => !rejected.has(pairKey(c.movementId, d))),
  );
  const wantedKeys = new Set(wanted.map(candidateKey));

  const keep = decisions.map((p) => p.id);
  const remove: string[] = [];
  const kept = new Set<string>();
  for (const c of existingCandidates(existing.filter((p) => !isPersonDecision(p)))) {
    if (wantedKeys.has(c.key) && !kept.has(c.key)) {
      keep.push(...c.pairIds);
      kept.add(c.key);
    } else {
      remove.push(...c.pairIds);
    }
  }
  const add = wanted.filter((c) => !kept.has(candidateKey(c)));
  return { keep, remove, add };
}

/**
 * Shared number 1, row kind "pair": the movements with at least one uncertain candidate, each ONCE, with how
 * many candidates it has. The first pair id (lowest) names the row.
 */
export function uncertainMovements(pairs: readonly PairLike[]): Array<{ movementId: string; pairId: string; candidateCount: number }> {
  const byMovement = new Map<string, { pairIds: string[]; groups: Set<string> }>();
  for (const p of pairs) {
    if (p.state !== "uncertain") continue;
    const entry = byMovement.get(p.movementId) ?? { pairIds: [], groups: new Set<string>() };
    entry.pairIds.push(p.id);
    entry.groups.add(p.candidateGroup ?? `single:${p.id}`);
    byMovement.set(p.movementId, entry);
  }
  return [...byMovement.entries()].map(([movementId, e]) => ({
    movementId,
    pairId: [...e.pairIds].sort()[0] ?? "",
    candidateCount: e.groups.size,
  }));
}
