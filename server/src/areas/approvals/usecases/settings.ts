import { z } from "zod";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { ESCALATE_AFTER_DAYS, REMIND_EVERY_DAYS } from "../domain/constants.js";
import type { Q } from "../domain/subjects.js";
import { callOf, parsed, withTransaction } from "./common.js";
import { pendingReviewOff, reviewSwitch, type PendingReviewOff } from "./review-switch.js";

/**
 * The approval settings of W8 (approval_settings, one row per organisation): the fallback group of rule 15, the
 * reminder and escalation rhythm, who sets delegations, the AI switches of rule 12, and "a change to a payment policy
 * needs a second admin" (its own switch: review-switch.ts). Read with the defaults when the organisation never saved them.
 */
export interface ApprovalSettings {
  fallbackGroupId: string | null;
  remindEveryDays: number;
  escalateAfterDays: number;
  delegationManagedBy: "each_person" | "admins";
  aiReviewOn: boolean;
  aiMayClearExpenses: boolean;
  policyChangeReview: boolean;
}
export const DEFAULT_SETTINGS: ApprovalSettings = { fallbackGroupId: null, remindEveryDays: REMIND_EVERY_DAYS, escalateAfterDays: ESCALATE_AFTER_DAYS, delegationManagedBy: "each_person", aiReviewOn: false, aiMayClearExpenses: false, policyChangeReview: false };
const Body = z
  .object({
    fallbackGroupId: z.string().regex(/^pgp_[0-9a-z]{6,40}$/).nullable(),
    remindEveryDays: z.number().int().min(0).max(90),
    escalateAfterDays: z.number().int().min(0).max(365),
    delegationManagedBy: z.enum(["each_person", "admins"]),
    aiReviewOn: z.boolean(),
    aiMayClearExpenses: z.boolean(),
    policyChangeReview: z.boolean(),
  })
  .partial()
  .strict();

export async function settingsOf(db: Q, organisationId: string): Promise<ApprovalSettings> {
  const r = await db.query<Record<string, unknown>>(
    `SELECT fallback_group_id, remind_every_days::int AS remind, escalate_after_days::int AS escalate, delegation_managed_by, ai_review_on, ai_may_clear_expenses, policy_change_review_on
     FROM approval_settings WHERE organisation_id = $1`,
    [organisationId],
  );
  const x = r.rows[0];
  if (x === undefined) return { ...DEFAULT_SETTINGS };
  return {
    fallbackGroupId: (x.fallback_group_id as string | null) ?? null, remindEveryDays: Number(x.remind), escalateAfterDays: Number(x.escalate),
    delegationManagedBy: x.delegation_managed_by as ApprovalSettings["delegationManagedBy"], aiReviewOn: x.ai_review_on === true, aiMayClearExpenses: x.ai_may_clear_expenses === true,
    policyChangeReview: x.policy_change_review_on === true,
  };
}

export async function getApprovalSettings(ctx: UseCaseContext): Promise<ApprovalSettings & { pendingReviewOff: PendingReviewOff | null }> {
  const { session, db } = callOf(ctx);
  return { ...(await settingsOf(db.pool, session.organisationId)), pendingReviewOff: await pendingReviewOff(db.pool, session.organisationId) };
}

export async function updateApprovalSettings(ctx: UseCaseContext, rawBody: unknown): Promise<ApprovalSettings & { id: string; pendingReviewOff: PendingReviewOff | null }> {
  const b = parsed(Body, rawBody, "body");
  const { session, db } = callOf(ctx);
  const org = session.organisationId;
  if (b.fallbackGroupId) {
    const found = await db.pool.query(`SELECT 1 FROM people_group WHERE id = $1 AND organisation_id = $2`, [b.fallbackGroupId, org]);
    if ((found.rowCount ?? 0) === 0) throw new ApiFailure("invalid", "fallbackGroupId: no people group of this organisation", { fields: [{ path: "/body/fallbackGroupId", problem: "not a group of this organisation" }] });
  }
  const { now } = callOf(ctx);
  await withTransaction(db, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`approval-settings:${org}`]);
    const before = await settingsOf(client, org);
    const policyChangeReview = await reviewSwitch(client, { organisationId: org, personId: session.personId, now: before.policyChangeReview, asked: b.policyChangeReview, at: now });
    const s = { ...before, ...b, policyChangeReview };
    await client.query(
      `INSERT INTO approval_settings (organisation_id, fallback_group_id, remind_every_days, escalate_after_days, delegation_managed_by, ai_review_on, ai_may_clear_expenses, policy_change_review_on)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (organisation_id) DO UPDATE SET fallback_group_id = $2, remind_every_days = $3, escalate_after_days = $4, delegation_managed_by = $5, ai_review_on = $6,
         ai_may_clear_expenses = $7, policy_change_review_on = $8`,
      [org, s.fallbackGroupId, s.remindEveryDays, s.escalateAfterDays, s.delegationManagedBy, s.aiReviewOn, s.aiMayClearExpenses, s.policyChangeReview],
    );
  });
  return { id: org, ...(await settingsOf(db.pool, org)), pendingReviewOff: await pendingReviewOff(db.pool, org) };
}
