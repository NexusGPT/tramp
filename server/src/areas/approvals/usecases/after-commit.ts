import type pg from "pg";
import { newId, withTransaction, type CoreDatabase } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { approvalSubjectOf, areaPort, type ApprovalDecidedState, type ApprovalSubject } from "../../../ports/v2/index.js";
import { AFTER_COMMIT_LEASE_MINUTES, AFTER_COMMIT_MAX_ATTEMPTS } from "../domain/constants.js";
import type { Q } from "../domain/subjects.js";

/**
 * The steps AFTER a flow's end commits, each with its own due row, tries and end:
 * - the subject's step (`approvals.after_commit_due`): its outside call (svc-bills-pay: database writes stay in
 *   onDecided, the bank goes in onCommitted). Until core-seams adds onCommitted to ApprovalSubject, a subject passes
 *   it on the object it registers: `registerApprovalSubject(type, { onDecided, onCommitted })`, typed
 *   ApprovalSubjectWithCommit. The due row's id is the decision key (at most 35 characters).
 * - the developer notice (`approvals.notice_due`, approved and rejected only): the webhooks port's emit, ids only
 *   (approvals.md 362), eventLogId = its due row. A notice that fails never reruns the subject's step (round 5).
 * Both due rows are written in the decision's transaction, before the subject's onDecided (its failure never drops
 * them). They run once the transaction commits; the job `approvals.after-commit` runs any left (a process stopped
 * first, a failure). A step holds no pool connection while it runs (round 7: five releases at once never wait on the
 * runner's own connections): a short transaction claims it (a try-lock per flow, its end and any live claim read
 * first, then a `_running` row), the step runs with no connection held, and its done or failed row, naming the claim,
 * is written after. Never twice: a live claim (younger than AFTER_COMMIT_LEASE_MINUTES, with no end naming it) or a
 * done row stops a second runner; a claim left by a stopped process is taken again after the lease. A failure never
 * undoes the decision: one failed row each time; after AFTER_COMMIT_MAX_ATTEMPTS failures one given-up row, and the
 * job leaves it to a person. The decision key is for the subject's own dedupe; the bank's idempotency key stays the
 * payment order id (round 4).
 */
export interface CommittedDecision {
  subjectId: string;
  flowState: ApprovalDecidedState;
  round: number;
  /** One per flow end, at most 35 characters: the id of the decision's due row. */
  decisionKey: string;
}
export type ApprovalSubjectWithCommit = ApprovalSubject & { onCommitted?(input: CommittedDecision): Promise<void> };
const stepOf = (subjectType: string) => (approvalSubjectOf(subjectType) as ApprovalSubjectWithCommit | undefined)?.onCommitted;
/** The try-lock of a flow's after-commit steps (a test or a second runner holds it to keep the step waiting). */
export const afterCommitLockName = (flowId: string) => `approval-after:${flowId}`;

type DueDetail = { subjectType: string; subjectId: string; flowState: ApprovalDecidedState; round: number; flowId: string; entityId: string };
type Due = { id: string; organisation_id: string; action: string; detail: DueDetail };

/** The subject's step. Answers what the done row records. */
async function subjectStep(due: Due): Promise<Record<string, unknown>> {
  const step = stepOf(due.detail.subjectType);
  if (step !== undefined) await step({ subjectId: due.detail.subjectId, flowState: due.detail.flowState, round: due.detail.round, decisionKey: due.id });
  return {};
}

/** The developer notice of a flow's end; skipped (and done) while no part registers the webhooks port. */
async function notice(due: Due): Promise<Record<string, unknown>> {
  let port;
  try {
    port = areaPort("webhooks");
  } catch (e) {
    if (e instanceof ApiFailure && e.code === "not_built") return { skipped: "no webhooks port" };
    throw e;
  }
  const { flowId, subjectType, subjectId } = due.detail;
  await port.emit({ organisationId: due.organisation_id, entityId: due.detail.entityId ?? null, type: `approval.${due.detail.flowState}`, object: { flowId, subjectType, subjectId }, eventLogId: due.id });
  return {};
}

/** Each due row's kind: its own step and its own running, done, failed and given-up rows. */
const KINDS: Record<string, { run: (due: Due) => Promise<Record<string, unknown>>; running: string; done: string; failed: string; givenUp: string }> = {
  "approvals.after_commit_due": { run: subjectStep, running: "approvals.after_commit_running", done: "approvals.after_commit_done", failed: "approvals.after_commit_failed", givenUp: "approvals.after_commit_given_up" },
  "approvals.notice_due": { run: notice, running: "approvals.notice_running", done: "approvals.notice_done", failed: "approvals.notice_failed", givenUp: "approvals.notice_given_up" },
};
const ENDS = Object.values(KINDS).flatMap((k) => [k.done, k.givenUp]);

/** In the decision's transaction, before the subject is told: the flow's end is due after the commit. */
export async function noteDue(client: pg.PoolClient, end: DueDetail & { organisationId: string; at: string }): Promise<void> {
  const detail: DueDetail = { subjectType: end.subjectType, subjectId: end.subjectId, flowState: end.flowState, round: end.round, flowId: end.flowId, entityId: end.entityId };
  const actions = end.flowState === "approved" || end.flowState === "rejected" ? ["approvals.after_commit_due", "approvals.notice_due"] : ["approvals.after_commit_due"];
  for (const action of actions) {
    await client.query(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES ($1, $2, NULL, $3, $4, $5, $6)`, [
      newId("event_log"), end.organisationId, action, end.flowId, end.at, JSON.stringify(detail),
    ]);
  }
}

const log = (q: Q, action: string, due: Due, at: string, detail: Record<string, unknown> = {}) =>
  q.query(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES ($1, $2, NULL, $3, $4, $5, $6)`, [newId("event_log"), due.organisation_id, action, due.id, at, JSON.stringify(detail)]);

/**
 * Claims one due step in a short transaction of its own: null when it is done, given up, claimed by a live runner, or
 * its flow's try-lock is held; else the id of the `_running` row, which its done or failed row names.
 */
async function claim(db: CoreDatabase, due: Due, now: string): Promise<string | null> {
  const kind = KINDS[due.action]!;
  return withTransaction(db, async (client) => {
    const got = await client.query<{ ok: boolean }>(`SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS ok`, [afterCommitLockName(due.detail.flowId)]);
    if (got.rows[0]?.ok !== true) return null;
    const ended = await client.query(`SELECT 1 FROM event_log WHERE action = ANY($2::text[]) AND record_id = $1`, [due.id, ENDS]);
    if ((ended.rowCount ?? 0) > 0) return null;
    const live = await client.query(
      `SELECT 1 FROM event_log r WHERE r.action = $2 AND r.record_id = $1 AND r.at > $3::timestamptz - make_interval(mins => $4)
         AND NOT EXISTS (SELECT 1 FROM event_log x WHERE x.record_id = $1 AND x.detail->>'claim' = r.id)`,
      [due.id, kind.running, now, AFTER_COMMIT_LEASE_MINUTES],
    );
    if ((live.rowCount ?? 0) > 0) return null;
    const id = newId("event_log");
    await client.query(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES ($1, $2, NULL, $3, $4, $5, '{}')`, [id, due.organisation_id, kind.running, due.id, now]);
    return id;
  });
}

/** Runs the due steps (of one subject, or all): each at most once to success. Answers how many ran to success. */
export async function runDueSteps(db: CoreDatabase, now: string, subjectId: string | null = null): Promise<number> {
  const r = await db.pool.query<Due>(
    `SELECT d.id, d.organisation_id, d.action, d.detail FROM event_log d WHERE d.action = ANY($2::text[]) AND ($1::text IS NULL OR d.detail->>'subjectId' = $1)
       AND NOT EXISTS (SELECT 1 FROM event_log x WHERE x.action = ANY($3::text[]) AND x.record_id = d.id)
     ORDER BY d.at, d.action, d.id`,
    [subjectId, Object.keys(KINDS), ENDS],
  );
  let done = 0;
  for (const due of r.rows) {
    const kind = KINDS[due.action]!;
    const claimId = await claim(db, due, now);
    if (claimId === null) continue;
    // no pool connection is held from here until the step ends
    let outcome: { ok: true; detail: Record<string, unknown> } | { ok: false; error: string };
    try {
      outcome = { ok: true, detail: await kind.run(due) };
    } catch (e) {
      outcome = { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
    }
    if (outcome.ok) {
      await log(db.pool, kind.done, due, now, { ...outcome.detail, claim: claimId });
      done += 1;
      continue;
    }
    await log(db.pool, kind.failed, due, now, { error: outcome.error, claim: claimId });
    const failed = await db.pool.query<{ n: string }>(`SELECT count(*)::text AS n FROM event_log WHERE action = $2 AND record_id = $1`, [due.id, kind.failed]);
    if (Number(failed.rows[0]?.n ?? 0) >= AFTER_COMMIT_MAX_ATTEMPTS) await log(db.pool, kind.givenUp, due, now, { attempts: AFTER_COMMIT_MAX_ATTEMPTS });
  }
  return done;
}

/** After a decision committed: its subject's due steps, at once. Never throws: what fails stays due for the job. */
export async function afterCommit(db: CoreDatabase, now: string, subjectId: string): Promise<void> {
  try {
    await runDueSteps(db, now, subjectId);
  } catch (e) {
    console.error("approvals: after-commit step left for the job", e);
  }
}
