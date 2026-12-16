import type { JobContext } from "../../jobs/context.js";
import type { AreaJob, AreaRunTime } from "../../ports/v2/index.js";
import { markInvited, sendInviteMail } from "./use-cases/invite-mail.js";

/**
 * The daily run of People (R8), found by server/src/jobs/index.ts (loadAreaJobs): invites scheduled for today or
 * before leave (sendInvite `schedule`), then invites past their expiry become `invite_expired` (send again to renew).
 */
export async function runInvites(ctx: JobContext, time: AreaRunTime): Promise<{ sent: number; expired: number }> {
  const due = await ctx.db.pool.query<{ id: string; organisation_id: string; email: string }>(
    `SELECT id, organisation_id, email FROM person WHERE invite_scheduled_on <= $1::date AND status IN ('draft', 'invited', 'invite_expired') ORDER BY id`,
    [time.today],
  );
  for (const p of due.rows) {
    await markInvited(ctx.db, p.organisation_id, [p.id], time.now);
    await sendInviteMail(ctx.db, ctx.ports, p.organisation_id, p.email);
  }
  const expired = await ctx.db.pool.query(`UPDATE person SET status = 'invite_expired' WHERE status = 'invited' AND invite_expires_at < $1::timestamptz`, [time.now]);
  return { sent: due.rows.length, expired: expired.rowCount ?? 0 };
}

export const jobs: AreaJob<JobContext>[] = [{ name: "security-roles.invites", area: "security-roles", cadence: { kind: "daily" }, run: runInvites }];
