import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { PAUSE_DAYS } from "../constants.js";
import { addDays } from "../db.js";
import { recordId } from "../ids.js";

export const PauseBody = z.object({ days: z.union(PAUSE_DAYS.map((d) => z.literal(d)) as [z.ZodLiteral<1>, z.ZodLiteral<3>, z.ZodLiteral<5>, z.ZodLiteral<7>]) }).strict();
/** EXP_PAUSE_ONCE_EVERY_DAYS: one pause per 14 days (the default of section 7). */
const ONCE_EVERY_DAYS = 14;

/** PUT /v1/me/reminder-pause (row 60): no reminder to the person for 1, 3, 5 or 7 days; one pause per period. */
export async function pauseReminders(ctx: UseCaseContext, body: z.infer<typeof PauseBody>): Promise<unknown> {
  const session = sessionOf(ctx);
  const today = ctx.ports.clock.today();
  return withTransaction(dbOf(ctx), async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('reminder-pause:' || $1))`, [session.personId]);
    const last = await c.query<{ from: string }>(`SELECT to_char("from", 'YYYY-MM-DD') AS from FROM reminder_pause WHERE person_id = $1 AND organisation_id = $2 ORDER BY "from" DESC LIMIT 1`, [session.personId, session.organisationId]);
    const prev = last.rows[0]?.from;
    if (prev !== undefined && addDays(prev, ONCE_EVERY_DAYS) > today) throw new ApiFailure("conflict", `one pause per ${ONCE_EVERY_DAYS} days: the next is allowed on ${addDays(prev, ONCE_EVERY_DAYS)}`);
    const home = [...session.entityIds].sort()[0];
    if (home === undefined) throw new ApiFailure("not_allowed", "this person has no entity");
    const id = recordId("reminder_pause");
    const until = addDays(today, body.days);
    await c.query(`INSERT INTO reminder_pause (id, organisation_id, entity_id, person_id, "from", until) VALUES ($1, $2, $3, $4, $5, $6)`, [id, session.organisationId, home, session.personId, today, until]);
    return { id, from: today, until, nextAllowedOn: addDays(today, ONCE_EVERY_DAYS) };
  });
}
