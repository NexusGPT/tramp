import { MAILBOX_BACKFILL_DAYS } from "../constants.js";
import type { Sql } from "../store.js";

export interface ReadingRow { connection_id: string; entity_id: string; label: string | null; provider: string; state: string; last_read_at: Date | null; reach: string | null; person_id: string | null; exclude_internal: boolean | null; exclude_subject_words: string[] | null; backfill_days: number | string | null; backfilled_at: Date | null }

export const READING_SELECT = `SELECT c.id AS connection_id, c.entity_id, c.label, c.provider, c.state, c.last_read_at, mr.reach, mr.person_id, mr.exclude_internal, mr.exclude_subject_words, mr.backfill_days, mr.backfilled_at
  FROM connection c JOIN entity e ON e.id = c.entity_id LEFT JOIN mail_reading mr ON mr.connection_id = c.id AND mr.organisation_id = e.organisation_id`;

/** The reading settings of one mailbox link; a link with no row yet reads with the defaults (extension.md section 5). */
export function readingView(r: ReadingRow) {
  return {
    connectionId: r.connection_id, entityId: r.entity_id, label: r.label, provider: r.provider, state: r.state, lastReadAt: r.last_read_at?.toISOString() ?? null,
    reach: r.reach ?? "entity_mailbox", excludeInternal: r.exclude_internal ?? false, excludeSubjectWords: r.exclude_subject_words ?? [],
    backfillDays: r.backfill_days === null ? MAILBOX_BACKFILL_DAYS : Number(r.backfill_days), // bigint in 0003: pg answers a string backfilledAt: r.backfilled_at?.toISOString() ?? null,
  };
}

export async function readingOf(sql: Sql, organisationId: string, connectionId: string): Promise<ReadingRow | undefined> {
  return (await sql<ReadingRow>(`${READING_SELECT} WHERE e.organisation_id = $1 AND c.id = $2 AND c.kind = 'mailbox'`, [organisationId, connectionId]))[0];
}
