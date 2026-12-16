import type { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { insertAttendee } from "../attendees.js";
import type { AttendeeIn } from "../attendees.js";

/** POST /v1/attendees (EXP-20): one attendee into the organisation's book; the answer carries its id. */
export async function addAttendee(ctx: UseCaseContext, body: z.infer<typeof AttendeeIn>): Promise<unknown> {
  const session = sessionOf(ctx);
  const home = [...session.entityIds].sort()[0];
  if (home === undefined) throw new ApiFailure("not_allowed", "this person has no entity");
  return withTransaction(dbOf(ctx), (c) => insertAttendee(c, { organisationId: session.organisationId, entityId: home }, body));
}
