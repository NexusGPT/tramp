import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { forgetTrustedDevice } from "../stores/device-store.js";

/** DELETE /v1/me/devices/{id} (forgetDevice, SEC-16): the device asks the second step again; another's is 404. */
export async function forgetDevice(ctx: UseCaseContext, input: { id: string }): Promise<{ id: string; forgotten: true }> {
  const session = sessionOf(ctx);
  const done = await forgetTrustedDevice(dbOf(ctx), { organisationId: session.organisationId, personId: session.personId, id: input.id, now: ctx.ports.clock.now() });
  if (!done) throw notFound();
  return { id: input.id, forgotten: true };
}
