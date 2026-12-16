import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { requireStepUp } from "../step-up.js";
import { deletePasskey } from "../stores/passkey-store.js";

/** DELETE /v1/me/passkeys/{id} (removePasskey, SEC-09): after a step-up of THIS session (SEC-17); only the person's own passkey; another's is 404. */
export async function removePasskey(ctx: UseCaseContext, input: { id: string; sessionToken: string | null }): Promise<{ id: string; removed: true }> {
  const session = sessionOf(ctx);
  await requireStepUp(dbOf(ctx), { sessionToken: input.sessionToken, personId: session.personId, now: ctx.ports.clock.now() });
  if (!(await deletePasskey(dbOf(ctx), { organisationId: session.organisationId, personId: session.personId, id: input.id }))) throw notFound();
  return { id: input.id, removed: true };
}
