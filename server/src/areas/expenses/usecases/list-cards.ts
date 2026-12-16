import { z } from "zod";
import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { seesAll } from "../db.js";
import { idOf } from "../input.js";

export const CardsQuery = z.object({ holderPersonId: idOf("per").optional(), entityId: idOf("ent").optional() }).strict();

/** GET /v1/cards: the company cards of the caller's entities with their last four digits; a member sees their own. */
export async function listCards(ctx: UseCaseContext, q: z.infer<typeof CardsQuery>): Promise<{ items: unknown[] }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  // a filter naming a person out of reach answers not_found: a member reaches only themself, a reviewer their organisation
  if (q.holderPersonId !== undefined) {
    const p = await db.query(`SELECT 1 FROM person WHERE id = $1 AND organisation_id = $2 AND ($3::boolean OR id = $4)`, [q.holderPersonId, session.organisationId, seesAll(session), session.personId]);
    if (p.rows.length === 0) throw notFound();
  }
  const r = await db.query(
    `SELECT c.id, c.entity_id AS "entityId", c.bank_account_iban AS "bankAccountIban", c.last4, c.holder_person_id AS "holderPersonId",
       p.name AS "holderName", c.program_id AS "programId", to_char(c.first_seen_on, 'YYYY-MM-DD') AS "firstSeenOn", to_char(c.last_seen_on, 'YYYY-MM-DD') AS "lastSeenOn"
     FROM bank_card c LEFT JOIN person p ON p.id = c.holder_person_id
     WHERE c.organisation_id = $1 AND c.entity_id = ANY($2::text[]) AND ($3::boolean OR c.holder_person_id = $4)
       AND ($5::text IS NULL OR c.holder_person_id = $5) AND ($6::text IS NULL OR c.entity_id = $6)
     ORDER BY c.entity_id, c.last4, c.id`,
    [session.organisationId, session.entityIds, seesAll(session), session.personId, q.holderPersonId ?? null, q.entityId ?? null],
  );
  return { items: r.rows };
}
