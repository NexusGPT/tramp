import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";

/**
 * GET /v1/movements/{movementId}/calendar-hint (EXT-33, EXT-34): the event around one payment and a memo proposal.
 * A calendar is read only on demand, through a `connection` of kind `calendar` (security-roles.md), and nothing of it
 * is stored (H14). Version 1's connections have only the kinds bank and mailbox, so no calendar link can exist yet:
 * the answer is `{hint: null}` with the reason, the same answer as a link with no event at that time. The movement
 * is in scope (the core checked {movementId}).
 */
export async function getCalendarHint(ctx: UseCaseContext, movementId: string) {
  const session = sessionOf(ctx);
  const links = await dbOf(ctx).pool.query(
    `SELECT 1 FROM connection c JOIN movement m ON m.entity_id = c.entity_id WHERE m.id = $1 AND c.entity_id = ANY($2::text[]) AND c.kind = 'calendar'`,
    [movementId, session.entityIds],
  );
  if ((links.rowCount ?? 0) === 0) return { hint: null, reason: "no calendar link for this payment's entity" };
  return { hint: null, reason: "the calendar port comes with the core seam CS-3 (docs/lanes/svc-intake.md)" };
}
