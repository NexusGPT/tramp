import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { seesAll } from "../db.js";
import { loadVersion, versionView } from "../policy-store.js";

export const PolicyQuery = z.object({ version: z.coerce.number().int().min(1).optional() }).strict();

/** GET /v1/entities/{entityId}/expense-policy: the published version and the draft (or one version by number). */
export async function getExpensePolicy(ctx: UseCaseContext, entityId: string, q: z.infer<typeof PolicyQuery>): Promise<unknown> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const notes = seesAll(session);
  if (q.version !== undefined) return { version: versionView(await loadVersion(db, session.organisationId, entityId, q.version), notes) };
  const draft = notes ? await loadVersion(db, session.organisationId, entityId, "draft") : null;
  return { published: versionView(await loadVersion(db, session.organisationId, entityId, "published"), notes), draft: versionView(draft, notes) };
}
