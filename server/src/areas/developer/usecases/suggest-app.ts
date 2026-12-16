import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { insertSuggestion } from "../adapters/directory-store.js";
import type { Suggestion } from "../adapters/directory-store.js";
import { newV2Id } from "../domain/basics.js";

export const SuggestAppBody = z.object({ name: z.string().trim().min(1).max(120), url: z.url().max(2000).optional(), why: z.string().max(2000).optional() }).strict();

/** POST /v1/apps/suggestions (suggestApp, DEV-47): stored for the admin; nothing leaves the copy by itself. */
export async function suggestApp(ctx: UseCaseContext, body: z.infer<typeof SuggestAppBody>): Promise<Suggestion> {
  const session = sessionOf(ctx);
  return insertSuggestion(dbOf(ctx).pool, {
    id: newV2Id("sgs"), organisationId: session.organisationId, personId: session.personId, name: body.name, url: body.url ?? null, why: body.why ?? null, createdAt: ctx.ports.clock.now(),
  });
}
