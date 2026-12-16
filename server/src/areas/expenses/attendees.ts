import { z } from "zod";
import type pg from "pg";
import { recordId } from "./ids.js";

/** One attendee as the book holds it (expenses.md `attendee`; EXP-20). */
export const AttendeeIn = z
  .object({
    name: z.string().trim().min(1, "no name").max(200),
    kind: z.enum(["employee", "client", "supplier", "other"]),
    company: z.string().trim().max(200).nullable().optional(),
    email: z.string().trim().email().max(320).nullable().optional(),
    personId: z.string().regex(/^per_[0-9a-z]{6,40}$/).nullable().optional(),
    healthcareProfessional: z.boolean().optional(),
  })
  .strict();
export type AttendeeIn = z.infer<typeof AttendeeIn>;

export const ATTENDEE_SELECT = `SELECT id, entity_id AS "entityId", name, kind, company, email, person_id AS "personId", healthcare_professional AS "healthcareProfessional" FROM attendee`;

/**
 * Adds one attendee to the organisation's book (kept on the caller's first entity: the book is one per organisation).
 * The same person (name, company, email) is one row: a second add answers the first. Runs in the caller's transaction.
 */
export async function insertAttendee(db: Pick<pg.Pool, "query">, s: { organisationId: string; entityId: string }, a: AttendeeIn): Promise<unknown> {
  await db.query(`SELECT pg_advisory_xact_lock(hashtext('attendee:' || $1 || ':' || lower($2)))`, [s.organisationId, a.name]);
  const same = await db.query(
    `${ATTENDEE_SELECT} WHERE organisation_id = $1 AND lower(name) = lower($2) AND coalesce(lower(company), '') = coalesce(lower($3), '') AND coalesce(lower(email), '') = coalesce(lower($4), '') LIMIT 1`,
    [s.organisationId, a.name, a.company || null, a.email || null],
  );
  if (same.rows[0] !== undefined) return same.rows[0];
  const id = recordId("attendee");
  const r = await db.query(
    `INSERT INTO attendee (id, organisation_id, entity_id, name, kind, company, email, person_id, healthcare_professional) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, entity_id AS "entityId", name, kind, company, email, person_id AS "personId", healthcare_professional AS "healthcareProfessional"`,
    [id, s.organisationId, s.entityId, a.name, a.kind, a.company || null, a.email || null, a.personId ?? null, a.healthcareProfessional ?? false],
  );
  return r.rows[0];
}
