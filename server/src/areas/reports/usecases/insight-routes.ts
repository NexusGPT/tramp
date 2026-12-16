import { z } from "zod";
import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { centsOf, requireStore } from "../db.js";
import { parseInput } from "../inputs.js";
import { callOf } from "./context.js";

/**
 * Savings insights (REP-25): the list and the decision on one. An insight of an entity outside the caller's scope is
 * not_found; one with no entity (organisation-wide) is the organisation's. The weekly job that FINDS insights
 * (duplicate subscriptions, price rises, unused licences, open paid twice) is not built this round (handoff): the
 * list shows what the store holds.
 */
export interface Insight {
  id: string;
  entityId: string | null;
  kind: string;
  supplierIds: string[];
  movementIds: string[];
  duplicateId: string | null;
  yearlySaving: { cents: number; currency: string } | null;
  state: "new" | "seen" | "dismissed" | "done";
  decidedBy: string | null;
  decidedAt: string | null;
  dismissReason: string | null;
  foundForWeek: string;
}

const COLS = `id, entity_id, kind, supplier_ids, movement_ids, duplicate_id, yearly_saving_cents::text AS cents, yearly_saving_currency, state,
  decided_by, decided_at, dismiss_reason, found_for_week`;
const insightOf = (r: Record<string, unknown>): Insight => ({
  id: String(r.id), entityId: (r.entity_id as string | null) ?? null, kind: String(r.kind), supplierIds: (r.supplier_ids as string[]) ?? [],
  movementIds: (r.movement_ids as string[]) ?? [], duplicateId: (r.duplicate_id as string | null) ?? null,
  yearlySaving: r.cents === null ? null : { cents: centsOf(r.cents as string), currency: String(r.yearly_saving_currency) },
  state: r.state as Insight["state"], decidedBy: (r.decided_by as string | null) ?? null,
  decidedAt: r.decided_at instanceof Date ? r.decided_at.toISOString() : null, dismissReason: (r.dismiss_reason as string | null) ?? null, foundForWeek: String(r.found_for_week),
});
const SCOPE = "organisation_id = $1 AND (entity_id IS NULL OR entity_id = ANY($2::text[]))";

export async function listInsights(ctx: UseCaseContext, query: unknown): Promise<{ insights: Insight[] }> {
  const c = callOf(ctx);
  const q = parseInput(z.object({ state: z.enum(["new", "seen", "dismissed", "done"]).optional() }).strict(), query, "query");
  await requireStore(c.pool, "insight");
  const rows = await c.sql<Record<string, unknown>>(`SELECT ${COLS} FROM insight WHERE ${SCOPE} AND ($3::text IS NULL OR state = $3) ORDER BY found_for_week DESC, id`, [c.session.organisationId, c.session.entityIds, q.state ?? null]);
  return { insights: rows.map(insightOf) };
}

const Decision = z.object({ decision: z.enum(["seen", "dismissed", "done"]), reason: z.string().trim().max(500).optional() }).strict();

/** POST /v1/insights/{insightId}/decision: seen, dismissed (with its reason) or done; a decided one answers conflict. */
export async function decideInsight(ctx: UseCaseContext, insightId: string, body: unknown): Promise<Insight> {
  const c = callOf(ctx);
  const b = parseInput(Decision, body, "body");
  if (b.decision === "dismissed" && (b.reason === undefined || b.reason === "")) throw new ApiFailure("invalid", "a dismissal says why", { fields: [{ path: "/body/reason", problem: "required to dismiss" }] });
  await requireStore(c.pool, "insight");
  const found = await c.sql<Record<string, unknown>>(`SELECT ${COLS} FROM insight WHERE id = $3 AND ${SCOPE}`, [c.session.organisationId, c.session.entityIds, insightId]);
  if (found[0] === undefined) throw notFound();
  const rows = await c.sql<Record<string, unknown>>(
    `UPDATE insight SET state = $2, decided_by = $3, decided_at = $4::timestamptz, dismiss_reason = $5 WHERE id = $1 AND state IN ('new', 'seen') RETURNING ${COLS}`,
    [insightId, b.decision, c.session.personId, c.now, b.decision === "dismissed" ? (b.reason ?? null) : null],
  );
  if (rows[0] === undefined) throw new ApiFailure("conflict", "this insight was already dismissed or done");
  return insightOf(rows[0]);
}
