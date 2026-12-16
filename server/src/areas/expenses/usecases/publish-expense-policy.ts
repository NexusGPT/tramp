import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { recheck } from "../checks.js";
import { FACTS_SELECT } from "../load.js";
import type { ExpenseFacts } from "../load.js";
import { loadVersion, versionView } from "../policy-store.js";
import { requirementsOf, saveRequirements } from "../requirements.js";

export const PublishBody = z.object({ draftNumber: z.number().int().min(1) }).strict();

/**
 * POST /v1/entities/{entityId}/expense-policy/publish (EXP-45): the draft becomes the published version and the old
 * one is retired. "A policy change applies to new and waiting expenses. Publishing does not re-check an expense
 * already approved" (section 7): every waiting expense of the entity is re-checked, in the same transaction.
 */
export async function publishExpensePolicy(ctx: UseCaseContext, entityId: string, body: z.infer<typeof PublishBody>): Promise<unknown> {
  const session = sessionOf(ctx);
  const published = await withTransaction(dbOf(ctx), async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('expense-policy:' || $1))`, [entityId]);
    const draft = await loadVersion(c, session.organisationId, entityId, "draft");
    if (draft === null || draft.number !== body.draftNumber) throw new ApiFailure("conflict", `the draft changed: the open draft is ${draft === null ? "none" : `number ${draft.number}`}`);
    await c.query(`UPDATE policy_version SET state = 'retired' WHERE organisation_id = $1 AND entity_id = $2 AND state = 'published'`, [session.organisationId, entityId]);
    await c.query(`UPDATE policy_version SET state = 'published', published_by = $2, published_at = $3 WHERE id = $1`, [draft.id, session.personId, ctx.ports.clock.now()]);
    const version = await loadVersion(c, session.organisationId, entityId, "published");
    const waiting = await c.query<ExpenseFacts & { last4: string | null }>(
      `${FACTS_SELECT.replace("FROM expense e", `, (SELECT last4 FROM bank_card bc WHERE bc.id = e.bank_card_id) AS last4 FROM expense e`)}
       WHERE e.organisation_id = $1 AND m.entity_id = $2 AND e.state IN ('to_complete', 'submitted', 'changes_requested') ORDER BY e.id FOR UPDATE OF e`,
      [session.organisationId, entityId],
    );
    for (const x of waiting.rows) {
      await saveRequirements(c, x, await requirementsOf(c, x, version));
      if (x.state === "submitted") await recheck(c, x, version, x.last4);
    }
    return { version, rechecked: waiting.rows.length };
  });
  return { id: published.version?.id ?? null, published: versionView(published.version, true), rechecked: published.rechecked };
}
