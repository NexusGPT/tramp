import type { Q } from "../domain/subjects.js";

/**
 * A delegation's state follows its dates (rule 13): on `today` (the service clock, Brussels) an active or scheduled
 * delegation whose end date has passed becomes inactive, and a scheduled one whose start date has come becomes
 * active. A skipped one stays skipped until its person unskips it. The approval check reads the dates too
 * (store/people.ts delegatesToday); this keeps the stored state true for the screens and the lists.
 */
export async function moveDelegations(q: Q, today: string): Promise<{ ended: number; started: number }> {
  // a database before 0003 has no delegation table (the scheduler test's month): nothing to move
  const table = await q.query<{ t: string | null }>(`SELECT to_regclass('public.delegation')::text AS t`);
  if (!table.rows[0]?.t) return { ended: 0, started: 0 };
  const ended = await q.query(`UPDATE delegation SET state = 'inactive' WHERE state IN ('active', 'scheduled') AND ends_on IS NOT NULL AND ends_on < $1::date`, [today]);
  const started = await q.query(`UPDATE delegation SET state = 'active' WHERE state = 'scheduled' AND starts_on <= $1::date AND (ends_on IS NULL OR ends_on >= $1::date)`, [today]);
  return { ended: ended.rowCount ?? 0, started: started.rowCount ?? 0 };
}
