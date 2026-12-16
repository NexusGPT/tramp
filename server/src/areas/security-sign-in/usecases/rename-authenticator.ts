import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { changeAuthenticator } from "../stores/authenticator-store.js";
import { requireStepUp } from "../step-up.js";
import { appNameOf } from "./add-authenticator.js";

/** PATCH /v1/me/authenticators/{id} (renameAuthenticator, SEC-14): only the person's own app; another's is 404. */
export async function renameAuthenticator(ctx: UseCaseContext, input: { id: string; name: unknown; sessionToken: string | null }): Promise<{ id: string; name: string }> {
  const name = appNameOf(input.name);
  const session = sessionOf(ctx);
  await requireStepUp(dbOf(ctx), { sessionToken: input.sessionToken, personId: session.personId, now: ctx.ports.clock.now() });
  const done = await changeAuthenticator(dbOf(ctx), { organisationId: session.organisationId, personId: session.personId, id: input.id, rename: name });
  if (!done) throw notFound();
  return { id: input.id, name };
}
