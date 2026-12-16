import { appendEvent, dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { endEverySession, personById } from "../stores/person-store.js";

/**
 * DELETE /v1/auth/sessions (signOutEverywhere, SEC-12): ends EVERY session of the signed-in person, phone and
 * computer. The next call of any of them answers 401 signed_out (the core checks the session row on each call).
 * The answer names the person (`id`), so the core's event step files one row for this write.
 */
export async function signOutEverywhere(ctx: UseCaseContext): Promise<{ id: string; signedOut: true; sessionsEnded: number }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const person = await personById(db, { organisationId: session.organisationId, personId: session.personId });
  if (person === null) throw new ApiFailure("signed_out", "the person of this session is gone");
  const ended = await endEverySession(db, person.email);
  return { id: person.id, signedOut: true, sessionsEnded: ended };
}

/** The same act for a person with no session (the alert's "Sign out everywhere" link). Files its own event row. */
export async function signOutEverywhereFor(ctx: UseCaseContext, person: { id: string; organisationId: string; email: string }, action: string): Promise<number> {
  const db = dbOf(ctx);
  const ended = await endEverySession(db, person.email);
  await appendEvent(db, { organisationId: person.organisationId, personId: person.id, action, recordId: person.id, at: ctx.ports.clock.now(), detail: { sessionsEnded: ended } });
  return ended;
}
