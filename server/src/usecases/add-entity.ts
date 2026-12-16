import { isGroupShown } from "@tramp/contracts";
import type { OrganisationApi } from "@tramp/contracts";
import type { z } from "zod";
import { dbOf, newId, sessionOf, withTransaction } from "../core/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";

/** docs/CONSTANTS.md C6: a bill at or above this total needs two steps, unless the body names another threshold. */
export const DEFAULT_APPROVAL_THRESHOLD_CENTS = 50_000;

/**
 * POST /v1/organisation/entities: Add an entity (a subsidiary, a centre).
 * server-core has already refused everyone without the `add_entity` right (a finance lead, or the lone approver).
 * The entity joins the CALLER's organisation, taken from the session, never from the body. With two or more
 * entities the organisation has subsidiaries and the Group entry shows (isGroupShown), in the same transaction.
 */
export async function addEntity(
  ctx: UseCaseContext,
  input: RouteInput<undefined, undefined, z.infer<typeof OrganisationApi.AddEntityBody>>,
): Promise<z.infer<typeof OrganisationApi.AddEntityResponse>> {
  const session = sessionOf(ctx);
  const body = input.body;
  const id = newId("entity");
  const thresholdCents = body.approvalThreshold?.cents ?? DEFAULT_APPROVAL_THRESHOLD_CENTS;
  const entityCount = await withTransaction(dbOf(ctx), async (client) => {
    // Lock the organisation row: two simultaneous adds then count each other, and has_subsidiaries never lags.
    await client.query(`SELECT id FROM organisation WHERE id = $1 FOR UPDATE`, [session.organisationId]);
    await client.query(
      `INSERT INTO entity (id, organisation_id, name, mailbox, approval_threshold_cents, approval_threshold_currency, created_at)
       VALUES ($1, $2, $3, $4, $5, 'EUR', $6)`,
      [id, session.organisationId, body.name, body.mailbox, thresholdCents, ctx.ports.clock.now()],
    );
    const counted = await client.query<{ n: string }>(`SELECT count(*) AS n FROM entity WHERE organisation_id = $1`, [session.organisationId]);
    const n = Number(counted.rows[0]?.n ?? 0);
    if (isGroupShown(n)) await client.query(`UPDATE organisation SET has_subsidiaries = true WHERE id = $1`, [session.organisationId]);
    return n;
  });
  return { entity: { id, name: body.name }, groupShown: isGroupShown(entityCount) };
}
