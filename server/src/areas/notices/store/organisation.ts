import type pg from "pg";
import { CHANNELS, type Channel } from "../domain/catalogue.js";

type Db = Pick<pg.Pool | pg.PoolClient, "query">;

/** organisation.channels_off (0004; rule 7.4, NOTE-04): the channels an admin turned off for everyone. */
export async function channelsOff(db: Db, organisationId: string): Promise<Channel[]> {
  const r = await db.query<{ channels_off: string[] }>(`SELECT channels_off FROM organisation WHERE id = $1`, [organisationId]);
  return (r.rows[0]?.channels_off ?? []).filter((c): c is Channel => (CHANNELS as readonly string[]).includes(c));
}

/** Saves the organisation's channels off (push, email, slack, teams: the column's own list). */
export async function setChannelsOff(db: Db, organisationId: string, off: readonly Channel[]): Promise<void> {
  await db.query(`UPDATE organisation SET channels_off = $2 WHERE id = $1`, [organisationId, off]);
}
