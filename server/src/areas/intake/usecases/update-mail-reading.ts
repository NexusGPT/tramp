import type { z } from "zod";
import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import type { UpdateReadingBody } from "../bodies.js";
import { MAILBOX_BACKFILL_DAYS } from "../constants.js";
import { intakeSql, newIntakeId } from "../store.js";
import { readingOf, readingView } from "./reading-view.js";
import type { ReadingRow } from "./reading-view.js";

/** PATCH /v1/mail-readings/{connectionId} (W3, W4): the exclusions and the look-back of one link (three-null rule). */
export async function updateMailReading(ctx: UseCaseContext, connectionId: string, body: z.infer<typeof UpdateReadingBody>) {
  const session = sessionOf(ctx);
  const sql = intakeSql(dbOf(ctx).pool);
  const row = await readingOf(sql, session.organisationId, connectionId);
  if (row === undefined || (row.reach === "person" && row.person_id !== session.personId)) throw notFound();
  const pick = <T>(sent: T | null | undefined, stored: T | null, fallback: T): T => (sent === undefined ? (stored ?? fallback) : (sent ?? fallback));
  const next = {
    excludeInternal: pick(body.excludeInternal, row.exclude_internal, false),
    words: pick(body.excludeSubjectWords, row.exclude_subject_words, [] as string[]),
    backfillDays: pick(body.backfillDays, row.backfill_days, MAILBOX_BACKFILL_DAYS),
  };
  // One row per link (extension.md:225). 0003 keeps no unique key on connection_id (reported to the lead): the row is
  // updated when the link has one, else inserted.
  if (row.reach === null) {
    await sql(
      `INSERT INTO mail_reading (id, organisation_id, connection_id, reach, person_id, exclude_internal, exclude_subject_words, backfill_days, backfilled_at)
       VALUES ($1, $2, $3, 'entity_mailbox', NULL, $4, $5, $6, NULL)`,
      [newIntakeId("mrd"), session.organisationId, connectionId, next.excludeInternal, next.words, next.backfillDays],
    );
  } else {
    await sql(`UPDATE mail_reading SET exclude_internal = $3, exclude_subject_words = $4, backfill_days = $5 WHERE connection_id = $1 AND organisation_id = $2`, [
      connectionId,
      session.organisationId,
      next.excludeInternal,
      next.words,
      next.backfillDays,
    ]);
  }
  return readingView((await readingOf(sql, session.organisationId, connectionId)) as ReadingRow);
}
