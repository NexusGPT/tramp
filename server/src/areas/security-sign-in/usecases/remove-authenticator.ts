import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { requireStepUp } from "../step-up.js";
import { changeAuthenticator } from "../stores/authenticator-store.js";

/** DELETE /v1/me/authenticators/{id} (removeAuthenticator, SEC-14): only the person's own app; another's is 404. */
export async function removeAuthenticator(ctx: UseCaseContext, input: { id: string; sessionToken: string | null }): Promise<{ id: string; removed: true }> {
  const session = sessionOf(ctx);
  await requireStepUp(dbOf(ctx), { sessionToken: input.sessionToken, personId: session.personId, now: ctx.ports.clock.now() });
  const done = await changeAuthenticator(dbOf(ctx), { organisationId: session.organisationId, personId: session.personId, id: input.id, rename: null });
  if (!done) throw notFound();
  return { id: input.id, removed: true };
}
