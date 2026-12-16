import type pg from "pg";
import { newId } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { Q } from "../domain/subjects.js";

/**
 * The second-admin review switch itself: while the setting a change to a payment policy needs a second
 * admin is on, switching it off is a change another admin approves (the first ask is kept as an event row
 * `approvals.review_off_requested`; another admin's same ask applies it, `approvals.review_off_applied`), and the
 * switch never changes while a policy change waits for review (conflict).
 */
export interface PendingReviewOff {
  requestedBy: string;
  requestedAt: string;
}

/**
 * The ask no other admin applied yet: each applied row names the ask it applies (detail.requested), so two rows in the
 * same second never swap (event ids are random; their order says nothing).
 */
async function openAsk(db: Q, organisationId: string): Promise<{ id: string; person_id: string; at: Date | string } | null> {
  const r = await db.query<{ id: string; person_id: string; at: Date | string }>(
    `SELECT r.id, r.person_id, r.at FROM event_log r WHERE r.organisation_id = $1 AND r.action = 'approvals.review_off_requested' AND r.record_id = $1
       AND NOT EXISTS (SELECT 1 FROM event_log a WHERE a.organisation_id = $1 AND a.action = 'approvals.review_off_applied' AND a.record_id = $1 AND a.detail->>'requested' = r.id)
     ORDER BY r.at DESC, r.id DESC LIMIT 1`,
    [organisationId],
  );
  return r.rows[0] ?? null;
}

export async function pendingReviewOff(db: Q, organisationId: string): Promise<PendingReviewOff | null> {
  const ask = await openAsk(db, organisationId);
  if (ask === null) return null;
  return { requestedBy: ask.person_id, requestedAt: ask.at instanceof Date ? ask.at.toISOString() : String(ask.at) };
}

/**
 * The review switch the update may write: unchanged, refused while a change waits, or (switching off while on) a
 * first ask kept pending and the current value kept, until another admin asks the same.
 */
export async function reviewSwitch(client: pg.PoolClient, input: { organisationId: string; personId: string; now: boolean; asked: boolean | undefined; at: string }): Promise<boolean> {
  const { organisationId: org } = input;
  if (input.asked === undefined || input.asked === input.now) return input.now;
  const waiting = await client.query(`SELECT 1 FROM approval_policy_version WHERE organisation_id = $1 AND state = 'waiting_review' LIMIT 1`, [org]);
  if ((waiting.rowCount ?? 0) > 0) throw new ApiFailure("conflict", "a policy change waits for review: the review setting changes once it is reviewed");
  if (input.asked) return true;
  const pending = await openAsk(client, org);
  const note = (action: string, detail: Record<string, string>) =>
    client.query(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES ($1, $2, $3, $4, $2, $5, $6)`, [newId("event_log"), org, input.personId, action, input.at, JSON.stringify(detail)]);
  if (pending === null || pending.person_id === input.personId) {
    if (pending === null) await note("approvals.review_off_requested", {});
    return true;
  }
  await note("approvals.review_off_applied", { requested: pending.id });
  return false;
}
