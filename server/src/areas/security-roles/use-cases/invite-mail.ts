import type { CoreDatabase } from "../../../core/database.js";
import type { Ports } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { sendSignInCode } from "../../../usecases/request-code.js";

/** security-roles.md constants: INVITE_EXPIRY_DAYS. */
export const INVITE_EXPIRY_DAYS = 14;

/**
 * Marks people invited (their invite expires INVITE_EXPIRY_DAYS after `now`, R8) and clears a scheduled send date.
 * Every query is filtered on the organisation.
 */
export async function markInvited(db: CoreDatabase, organisationId: string, ids: string[], now: string): Promise<void> {
  await db.pool.query(
    `UPDATE person SET status = 'invited', invite_scheduled_on = NULL, invite_expires_at = $3::timestamptz + make_interval(days => $4)
     WHERE organisation_id = $1 AND id = ANY($2::text[])`,
    [organisationId, ids, now, INVITE_EXPIRY_DAYS],
  );
}

/** The invite mail: version 1's sign-in code (the local mail sink in every build and test). A held code (60 s) is no error. */
export async function sendInviteMail(db: CoreDatabase, ports: Pick<Ports, "clock" | "sender">, organisationId: string, to: string): Promise<void> {
  const org = (await db.pool.query<{ name: string }>(`SELECT name FROM organisation WHERE id = $1`, [organisationId])).rows[0];
  await sendSignInCode(db, ports, { email: to, purpose: "invite", organisationName: org?.name ?? null }).catch((e: unknown) => {
    if (e instanceof ApiFailure && e.code === "not_allowed") return "held";
    throw e;
  });
}
