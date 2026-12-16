import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { newV2Id, requireStore } from "../db.js";
import { CreateShareBody, parseInput } from "../inputs.js";
import { hasWholeOrganisation } from "../policy.js";
import { insertShares } from "../stores/shares.js";
import type { Share } from "../stores/shares.js";
import { mayEdit, seeDashboard, seeReport } from "../visibility.js";
import { callOf } from "./context.js";

/**
 * POST /v1/shares (createShare, REP-15): the owner shares a report or a dashboard with people of the organisation,
 * read-only, in "What I can see" (sender_view) or "Their own permissions" (own_permissions). Sharing needs a
 * whole-organisation scope (section 7): a member scoped to entities gets not_allowed, before anything is written.
 * A recipient outside the organisation, removed, or the sharer themself, is `invalid`. A notice to each recipient
 * goes through the notices port when svc-notices has registered it (handoff: not sent while it is missing).
 */
export async function createShare(ctx: UseCaseContext, body: unknown): Promise<{ id: string; shares: Share[] }> {
  const c = callOf(ctx);
  const input = parseInput(CreateShareBody, body, "body");
  if (!hasWholeOrganisation(c.session.access.scope)) {
    throw new ApiFailure("not_allowed", "sharing needs access to the whole organisation (docs/spec/dashboards.md section 7)");
  }
  await requireStore(c.pool, "share");
  const seen = input.subject.type === "dashboard"
    ? await seeDashboard(c.pool, c.session, c.today, input.subject.id)
    : await seeReport(c.pool, c.session, c.today, input.subject.id);
  if (seen === null) throw notFound();
  if (!mayEdit(seen.seat)) throw new ApiFailure("not_allowed", "only the owner shares a report or a dashboard");
  const recipients = [...new Set(input.recipients)];
  const people = await c.sql<{ id: string; status: string }>(`SELECT id, status FROM person WHERE organisation_id = $1 AND id = ANY($2::text[])`, [c.session.organisationId, recipients]);
  const known = new Map(people.map((p) => [p.id, p.status]));
  const wrong = recipients.filter((r) => known.get(r) === undefined || known.get(r) === "removed" || r === c.session.personId);
  if (wrong.length > 0) {
    throw new ApiFailure("invalid", "a recipient is not a person of this organisation", { fields: wrong.map((w) => ({ path: "/body/recipients", problem: `${w} is not someone you can share with` })) });
  }
  const shares: Share[] = recipients.map((personId) => ({
    id: newV2Id("shr"),
    organisationId: c.session.organisationId,
    subjectType: input.subject.type,
    subjectId: input.subject.id,
    access: "view",
    recipientPersonId: personId,
    sharedBy: c.session.personId,
    accessMode: input.accessMode,
    createdAt: c.now,
    removedAt: null,
  }));
  await insertShares(c.pool, c.pool, shares);
  return { id: shares[0]?.id ?? "", shares };
}
