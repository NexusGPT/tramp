import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ATTENDEE_SELECT } from "../attendees.js";

/** GET /v1/attendees (EXP-20): the organisation's one attendee book. */
export async function listAttendees(ctx: UseCaseContext): Promise<{ items: unknown[] }> {
  const session = sessionOf(ctx);
  const r = await dbOf(ctx).pool.query(`${ATTENDEE_SELECT} WHERE organisation_id = $1 ORDER BY lower(name), id LIMIT 5000`, [session.organisationId]);
  return { items: r.rows };
}
