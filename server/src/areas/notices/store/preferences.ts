import type pg from "pg";
import type { Channel, Group } from "../domain/catalogue.js";
import type { PreferenceRow, Rhythm } from "../domain/preferences.js";

type Db = Pick<pg.Pool | pg.PoolClient, "query">;

/** The person's saved choices (`notice_preference`, 0003). No row = the catalogue default (5.3). */
export async function savedPreferences(db: Db, q: { organisationId: string; personId: string }): Promise<PreferenceRow[]> {
  const r = await db.query<{ group: Group; channel: Channel; on: boolean; rhythm: Rhythm }>(
    `SELECT "group", channel, "on", rhythm FROM notice_preference WHERE organisation_id = $1 AND person_id = $2`,
    [q.organisationId, q.personId],
  );
  return r.rows;
}

/**
 * Saves one (group, channel) choice of the person: the row is replaced, never doubled (0003 has no unique key on
 * (person, group, channel); a transaction-scoped advisory lock on the person serialises two saves). Run it in a
 * transaction (`db` is its client). Written only by the person or their one-click unsubscribe (5.3).
 */
export async function savePreference(
  db: pg.PoolClient,
  q: { id: string; organisationId: string; personId: string; group: Group; channel: Channel; on: boolean; rhythm: Rhythm; at: string },
): Promise<void> {
  await db.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`notice_preference:${q.personId}`]);
  const updated = await db.query(
    `UPDATE notice_preference SET "on" = $5, rhythm = $6, updated_at = $7 WHERE organisation_id = $1 AND person_id = $2 AND "group" = $3 AND channel = $4`,
    [q.organisationId, q.personId, q.group, q.channel, q.on, q.rhythm, q.at],
  );
  if ((updated.rowCount ?? 0) > 0) return;
  await db.query(
    `INSERT INTO notice_preference (id, organisation_id, person_id, "group", channel, "on", rhythm, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [q.id, q.organisationId, q.personId, q.group, q.channel, q.on, q.rhythm, q.at],
  );
}
