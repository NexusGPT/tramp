import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { openArea } from "../area.js";
import { bodyOf, optId } from "../input.js";
import { requireOwned } from "../owned.js";

/** `acts_for` (section 5): an assistant submits and edits for the people named here (R5 assistant add-on). */
export interface ActsForView { organisationId: string; assistantId: string; forPersonId: string; createdBy: string | null; createdAt: string | null }

interface Raw { organisation_id: string; assistant_id: string; for_person_id: string; created_by: string | null; created_at: Date | null }
const viewOf = (r: Raw): ActsForView => ({
  organisationId: r.organisation_id, assistantId: r.assistant_id, forPersonId: r.for_person_id, createdBy: r.created_by, createdAt: r.created_at?.toISOString() ?? null,
});

export async function listActsFor(ctx: UseCaseContext, personId: string): Promise<{ actsFor: ActsForView[] }> {
  const area = await openArea(ctx);
  const rows = await area.pool.query<Raw>(`SELECT * FROM acts_for WHERE organisation_id = $1 AND assistant_id = $2 ORDER BY for_person_id`, [area.organisationId, personId]);
  return { actsFor: rows.rows.map(viewOf) };
}

/** POST /v1/people/{personId}/acts-for: `{ forPersonId }`, a person of the organisation other than the assistant. */
export async function addActsFor(ctx: UseCaseContext, personId: string, raw: unknown): Promise<ActsForView> {
  const area = await openArea(ctx);
  const forPersonId = optId(bodyOf(raw), "forPersonId", "per");
  if (typeof forPersonId !== "string") throw new ApiFailure("invalid", "forPersonId is required");
  if (forPersonId === personId) throw new ApiFailure("invalid", "a person does not act for themself");
  await requireOwned(area.pool, area.organisationId, "person", [forPersonId]);
  const row = await area.pool.query<Raw>(
    `INSERT INTO acts_for (organisation_id, assistant_id, for_person_id, created_by, created_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (assistant_id, for_person_id) DO UPDATE SET created_by = acts_for.created_by RETURNING *`,
    [area.organisationId, personId, forPersonId, area.session.personId, area.now],
  );
  const first = row.rows[0];
  if (first === undefined) throw new ApiFailure("internal", "acts_for was not written");
  return viewOf(first);
}

export async function removeActsFor(ctx: UseCaseContext, personId: string, forPersonId: string): Promise<{ assistantId: string; forPersonId: string; removed: boolean }> {
  const area = await openArea(ctx);
  const r = await area.pool.query(`DELETE FROM acts_for WHERE organisation_id = $1 AND assistant_id = $2 AND for_person_id = $3`, [area.organisationId, personId, forPersonId]);
  return { assistantId: personId, forPersonId, removed: (r.rowCount ?? 0) > 0 };
}
