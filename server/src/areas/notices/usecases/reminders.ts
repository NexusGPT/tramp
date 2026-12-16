import { z } from "zod";
import { dbOf, requireEntityInScope, sessionOf } from "../../../core/index.js";
import { ApiFailure, type UseCaseContext } from "../../../ports/index.js";
import { REMIND_MIN_INTERVAL_HOURS } from "../domain/constants.js";
import { parsed } from "./list-notices.js";
import { sendNotice } from "./send-notice.js";

const EntityQuery = z.object({ entityId: z.string().regex(/^ent_[0-9a-z]{6,40}$/).optional() }).strict();
const SendBody = z
  .object({
    kind: z.enum(["missing_items", "pending_approval"]),
    personIds: z.array(z.string().regex(/^per_[0-9a-z]{6,40}$/)).min(1).max(500).optional(),
    all: z.literal(true).optional(),
    entityId: z.string().regex(/^ent_[0-9a-z]{6,40}$/).optional(),
  })
  .strict()
  .refine((b) => (b.personIds === undefined) !== (b.all === undefined), "give personIds or all: true");

type Line = { personId: string; name: string; count: number; totalCents: number; lastReminded: string | null };

/** Missing items per person: open items of the entities a member is linked to (a whole-organisation person: all). */
const MISSING_SQL = `
SELECT p.id AS "personId", p.name, count(o.id)::int AS count, coalesce(sum(m.amount_cents), 0)::bigint AS "totalCents",
  (SELECT max(n.created_at) FROM notice n WHERE n.organisation_id = p.organisation_id AND n.recipient_person_id = p.id AND n.kind = 'reminder_missing_items') AS "lastReminded"
FROM person p JOIN entity e ON e.organisation_id = p.organisation_id
JOIN open_item o ON o.entity_id = e.id AND o.state IN ('waiting', 'late') JOIN movement m ON m.id = o.movement_id AND m.entity_id = o.entity_id
WHERE p.organisation_id = $1 AND p.status = 'active' AND e.id = ANY($2) AND ($3::text IS NULL OR e.id = $3)
  AND (p.whole_organisation OR p.role <> 'member' OR EXISTS (SELECT 1 FROM person_entity pe WHERE pe.person_id = p.id AND pe.entity_id = e.id))
GROUP BY p.id, p.name, p.organisation_id ORDER BY p.name`;
/** Pending approvals per approver: version 1's bills waiting on a finance lead (the one approval engine is svc-approvals'). */
const PENDING_SQL = `
SELECT p.id AS "personId", p.name, count(b.id)::int AS count, coalesce(sum(b.total_cents), 0)::bigint AS "totalCents",
  (SELECT max(n.created_at) FROM notice n WHERE n.organisation_id = p.organisation_id AND n.recipient_person_id = p.id AND n.kind = 'reminder_pending_approval') AS "lastReminded"
FROM person p JOIN entity e ON e.organisation_id = p.organisation_id JOIN bill b ON b.entity_id = e.id AND b.stage = 'to_approve'
WHERE p.organisation_id = $1 AND p.status = 'active' AND p.role = 'finance_lead' AND e.id = ANY($2) AND ($3::text IS NULL OR e.id = $3)
GROUP BY p.id, p.name, p.organisation_id ORDER BY p.name`;

async function lines(ctx: UseCaseContext, sql: string, entityId: string | null): Promise<Line[]> {
  const s = sessionOf(ctx);
  const r = await dbOf(ctx).pool.query<Line & { totalCents: string; lastReminded: Date | null }>(sql, [s.organisationId, s.entityIds, entityId]);
  return r.rows.map((x) => ({ ...x, totalCents: Number(x.totalCents), lastReminded: x.lastReminded === null ? null : new Date(x.lastReminded).toISOString() }));
}

/** GET /v1/reminders (getReminders): screen 4.7's two drawers. */
export async function getReminders(ctx: UseCaseContext, query: unknown) {
  const q = parsed(EntityQuery, query, "query");
  if (q.entityId) requireEntityInScope(sessionOf(ctx), q.entityId);
  const money = (l: Line) => ({ ...l, total: { cents: l.totalCents, currency: "EUR" } });
  return { missingItems: (await lines(ctx, MISSING_SQL, q.entityId ?? null)).map(money), pendingApprovals: (await lines(ctx, PENDING_SQL, q.entityId ?? null)).map(money) };
}

/**
 * POST /v1/reminders (sendReminders, NOTE-25): the fixed reminder, at most once a day per person (rule 7.16):
 * the dedupe key holds the day, so a second Remind the same day writes nothing. All already reminded → conflict.
 */
export async function sendReminders(ctx: UseCaseContext, body: unknown) {
  const b = parsed(SendBody, body, "body");
  const s = sessionOf(ctx);
  if (b.entityId) requireEntityInScope(s, b.entityId);
  const all = await lines(ctx, b.kind === "missing_items" ? MISSING_SQL : PENDING_SQL, b.entityId ?? null);
  const chosen = b.all ? all : all.filter((l) => b.personIds?.includes(l.personId));
  const today = ctx.ports.clock.today();
  const kind = b.kind === "missing_items" ? "reminder_missing_items" : "reminder_pending_approval";
  const sent: string[] = [];
  const skipped: Array<{ personId: string; nextAllowedAt: string }> = [];
  const nextDay = new Date(Date.parse(`${today}T00:00:00Z`) + REMIND_MIN_INTERVAL_HOURS * 3_600_000).toISOString();
  for (const l of chosen) {
    const r = await sendNotice(
      { db: dbOf(ctx), ports: ctx.ports, env: ctx.env, sentByArea: "NOTE" },
      { organisationId: s.organisationId, entityId: b.entityId ?? null, recipientPersonId: l.personId, kind, subjectType: "none", subjectId: null, facts: { count: String(l.count), total: { cents: l.totalCents, currency: "EUR" } }, dedupeKey: `${kind}:${l.personId}:${today}` },
    );
    if (r.created) sent.push(l.personId);
    else skipped.push({ personId: l.personId, nextAllowedAt: nextDay });
  }
  if (chosen.length > 0 && sent.length === 0) {
    const retryAfterSeconds = Math.max(1, Math.round((Date.parse(nextDay) - Date.parse(ctx.ports.clock.now())) / 1000));
    throw new ApiFailure("conflict", `every chosen person was already reminded today; next allowed ${nextDay}`, { retryAfterSeconds });
  }
  return { id: sent[0] ?? s.personId, sent: sent.length, skipped };
}
