import { z } from "zod";
import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { recordId } from "../ids.js";

export const OptOutBody = z.object({ email: z.string().trim().toLowerCase().email().max(320) }).strict();

/**
 * The private mailboxes tramp must never read (EXP-H7). The mailbox job of extension.md reads this list before it
 * opens any mailbox.
 */
export async function listOptOuts(ctx: UseCaseContext): Promise<{ items: unknown[] }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const r = await db.query(`SELECT id, email, added_by AS "addedBy" FROM mailbox_opt_out WHERE organisation_id = $1 ORDER BY email, id`, [session.organisationId]);
  return { items: r.rows };
}

/** POST /v1/mailbox-opt-outs: one row per address and organisation, also when two adds of it run at once. */
export async function addOptOut(ctx: UseCaseContext, body: z.infer<typeof OptOutBody>): Promise<unknown> {
  const session = sessionOf(ctx);
  const home = [...session.entityIds].sort()[0];
  if (home === undefined) throw new ApiFailure("not_allowed", "this person has no entity");
  const id = await withTransaction(dbOf(ctx), async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('mailbox-opt-out:' || $1 || ':' || $2))`, [session.organisationId, body.email]);
    const found = await c.query<{ id: string }>(`SELECT id FROM mailbox_opt_out WHERE organisation_id = $1 AND lower(email) = $2`, [session.organisationId, body.email]);
    const known = found.rows[0]?.id;
    if (known !== undefined) return known;
    const fresh = recordId("mailbox_opt_out");
    await c.query(`INSERT INTO mailbox_opt_out (id, organisation_id, entity_id, email, added_by) VALUES ($1, $2, $3, $4, $5)`, [fresh, session.organisationId, home, body.email, session.personId]);
    return fresh;
  });
  return { id, email: body.email, addedBy: session.personId };
}

export async function removeOptOut(ctx: UseCaseContext, id: string): Promise<{ id: string; removed: true }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  if (!/^mo_[0-9a-z]{6,40}$/.test(id)) throw notFound();
  const r = await db.query(`DELETE FROM mailbox_opt_out WHERE id = $1 AND organisation_id = $2`, [id, session.organisationId]);
  if ((r.rowCount ?? 0) === 0) throw notFound();
  return { id, removed: true };
}

/** DELETE /dev/v1/receipt-opt-outs?email=…: the developer interface removes an opt-out by its address. */
export async function removeOptOutByEmail(ctx: UseCaseContext, q: z.infer<typeof OptOutBody>): Promise<{ email: string; removed: boolean }> {
  const session = sessionOf(ctx);
  const r = await dbOf(ctx).pool.query(`DELETE FROM mailbox_opt_out WHERE organisation_id = $1 AND lower(email) = $2`, [session.organisationId, q.email]);
  return { email: q.email, removed: (r.rowCount ?? 0) > 0 };
}
