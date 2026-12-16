import type pg from "pg";

type Db = pg.Pool | pg.PoolClient;

/**
 * H4: ends every session of these people (sessions belong to the sign-in user of their email; a user with a person in
 * another organisation signs in again there). Called when a person becomes inactive or removed.
 */
export async function endSessionsOf(db: Db, organisationId: string, personIds: string[]): Promise<number> {
  const r = await db.query(
    `DELETE FROM "session" WHERE "userId" IN (SELECT u.id FROM "user" u JOIN person p ON lower(p.email) = lower(u.email)
     WHERE p.organisation_id = $1 AND p.id = ANY($2::text[]))`,
    [organisationId, personIds],
  );
  return r.rowCount ?? 0;
}
