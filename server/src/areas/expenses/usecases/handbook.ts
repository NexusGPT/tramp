import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { seesAll } from "../db.js";
import { recordId } from "../ids.js";

export const HandbookBody = z
  .object({ source: z.enum(["generated", "pdf"]).default("generated"), title: z.string().max(200).nullable().default(null), subtitle: z.string().max(300).nullable().default(null), faq: z.string().max(100_000).nullable().default(null), notes: z.string().max(100_000).nullable().default(null) })
  .strict();
export const AckBody = z.object({ signedName: z.string().trim().min(1).max(200) }).strict();

/**
 * The employee handbook (row 47, W9): one draft and one published handbook per organisation; publishing replaces the
 * published one, whose acknowledgements stay with it. `state` holds draft, published or unpublished (the generated
 * table also has stray `published`/`unpublished` columns: docs/CORE-SEAMS-V2.md, left empty here).
 */
const SELECT = `SELECT id, source, title, subtitle, faq, notes, state FROM handbook`;
function requireAdmin(ctx: UseCaseContext): void {
  if (!seesAll(sessionOf(ctx)) || sessionOf(ctx).access.role === "accountant") throw new ApiFailure("not_allowed", "only a finance lead writes the handbook (manage_policy)");
}

export async function getHandbook(ctx: UseCaseContext): Promise<unknown> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const published = (await db.query<{ id: string }>(`${SELECT} WHERE organisation_id = $1 AND state = 'published' ORDER BY id DESC LIMIT 1`, [session.organisationId])).rows[0] ?? null;
  const draft = seesAll(session) ? ((await db.query(`${SELECT} WHERE organisation_id = $1 AND state = 'draft' LIMIT 1`, [session.organisationId])).rows[0] ?? null) : null;
  const mine = published === null ? null : ((await db.query(`SELECT to_char(signed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "signedAt" FROM handbook_ack WHERE handbook_id = $1 AND person_id = $2`, [published.id, session.personId])).rows[0] ?? null);
  const acks = published !== null && seesAll(session) ? (await db.query(`SELECT person_id AS "personId", signed_at IS NOT NULL AS signed, reminders_sent AS "remindersSent" FROM handbook_ack WHERE handbook_id = $1 ORDER BY person_id`, [published.id])).rows : [];
  return { published, draft, myAck: mine, acks };
}

export async function saveHandbook(ctx: UseCaseContext, body: z.infer<typeof HandbookBody>): Promise<unknown> {
  requireAdmin(ctx);
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const home = [...session.entityIds].sort()[0] ?? "";
  const found = await db.query<{ id: string }>(`SELECT id FROM handbook WHERE organisation_id = $1 AND state = 'draft' LIMIT 1`, [session.organisationId]);
  const id = found.rows[0]?.id ?? recordId("handbook");
  if (found.rows.length === 0) await db.query(`INSERT INTO handbook (id, organisation_id, entity_id, source, state) VALUES ($1, $2, $3, $4, 'draft')`, [id, session.organisationId, home, body.source]);
  await db.query(`UPDATE handbook SET source = $2, title = $3, subtitle = $4, faq = $5, notes = $6 WHERE id = $1`, [id, body.source, body.title, body.subtitle, body.faq, body.notes]);
  return (await db.query(`${SELECT} WHERE id = $1`, [id])).rows[0];
}

export async function publishHandbook(ctx: UseCaseContext): Promise<unknown> {
  requireAdmin(ctx);
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (c) => {
    const draft = (await c.query<{ id: string }>(`SELECT id FROM handbook WHERE organisation_id = $1 AND state = 'draft' LIMIT 1 FOR UPDATE`, [session.organisationId])).rows[0];
    if (draft === undefined) throw new ApiFailure("conflict", "there is no handbook draft to publish");
    await c.query(`UPDATE handbook SET state = 'unpublished' WHERE organisation_id = $1 AND state = 'published'`, [session.organisationId]);
    await c.query(`UPDATE handbook SET state = 'published' WHERE id = $1`, [draft.id]);
    return (await c.query(`${SELECT} WHERE id = $1`, [draft.id])).rows[0];
  });
}

/** POST /v1/handbook/ack: the person signs with their own name; another name is `invalid` ("name differs"). */
export async function ackHandbook(ctx: UseCaseContext, body: z.infer<typeof AckBody>): Promise<unknown> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const hb = (await db.query<{ id: string; entity_id: string }>(`SELECT id, entity_id FROM handbook WHERE organisation_id = $1 AND state = 'published' LIMIT 1`, [session.organisationId])).rows[0];
  if (hb === undefined) throw new ApiFailure("conflict", "no handbook is published");
  const me = (await db.query<{ name: string }>(`SELECT name FROM person WHERE id = $1`, [session.personId])).rows[0];
  if (me === undefined || me.name.trim().toLowerCase() !== body.signedName.toLowerCase()) throw new ApiFailure("invalid", "the signed name differs from yours", { fields: [{ path: "body.signedName", problem: "name differs" }] });
  const now = ctx.ports.clock.now();
  await withTransaction(dbOf(ctx), async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('handbook-ack:' || $1 || ':' || $2))`, [hb.id, session.personId]);
    await c.query(
    `INSERT INTO handbook_ack (id, organisation_id, entity_id, handbook_id, person_id, signed_at, reminders_sent) SELECT $1, $2, $3, $4, $5, $6, 0
     WHERE NOT EXISTS (SELECT 1 FROM handbook_ack WHERE handbook_id = $4 AND person_id = $5)`,
    [recordId("handbook_ack"), session.organisationId, hb.entity_id, hb.id, session.personId, now],
    );
    await c.query(`UPDATE handbook_ack SET signed_at = coalesce(signed_at, $3) WHERE handbook_id = $1 AND person_id = $2`, [hb.id, session.personId, now]);
  });
  return { id: hb.id, handbookId: hb.id, personId: session.personId, signedAt: now };
}
