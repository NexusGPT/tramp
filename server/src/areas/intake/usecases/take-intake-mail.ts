import { withTransaction } from "../../../core/index.js";
import type { JobContext } from "../../../jobs/context.js";
import type { Purpose, Route } from "../constants.js";
import type { IntakeMessage } from "../domain/address.js";
import type { IntakeHandler, IntakeHandling } from "../handlers.js";
import { intakeMailId, intakeSql } from "../store.js";

/** One intake address as the mailbox job reads it. */
export interface ReadAddress {
  id: string;
  organisationId: string;
  entityId: string | null;
  purpose: Purpose;
  address: string;
  connectionId: string;
  route: Route;
  routeValue: string | null;
  createdBy: string;
}

export type Taken = "logged" | "seen" | "not_now";

class NotNow extends Error {}

/**
 * One email of one address, ONCE (H3): in ONE transaction the log line is inserted FIRST under the email's fixed id
 * (connection + message id), so a second run, or a second job, finds it and makes nothing; then the purpose's handler
 * writes what the email makes, then the line gets its outcome and the address its first and last email. A handler
 * that throws or answers "not now" rolls everything back: the next run reads the email again.
 */
export async function takeIntakeMail(job: JobContext, input: { address: ReadAddress; mail: IntakeMessage; now: string; refused: IntakeHandling | null; handler: IntakeHandler | null }): Promise<Taken> {
  const { address, mail, now } = input;
  const id = intakeMailId(address.connectionId, mail.messageId);
  try {
    return await withTransaction(job.db, async (client) => {
      const sql = intakeSql(client);
      const inserted = await sql<{ id: string }>(
        `INSERT INTO intake_mail (id, organisation_id, connection_id, intake_address_id, entity_id, purpose, address, message_id, in_reply_to, received_at, sender, subject, outcome, reason, bill_ids, made_ids, skipped_files, reply_state)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11, $12, 'skipped', 'being read', '{}', '{}', NULL, NULL) ON CONFLICT (id) DO NOTHING RETURNING id`,
        [id, address.organisationId, address.connectionId, address.id, address.entityId, address.purpose, address.address, mail.messageId, mail.inReplyTo, mail.receivedAt, mail.from, mail.subject],
      );
      if (inserted.length === 0) return "seen";
      const handling = input.refused ?? (input.handler === null ? null : await input.handler({ sql, ports: job.ports, log: job.log, now, intakeMailId: id, mail, address }));
      if (handling === null) throw new NotNow();
      await sql(
        `UPDATE intake_mail SET outcome = $2, reason = $3, bill_ids = $4, made_ids = $5, skipped_files = $6::jsonb, reply_state = $7 WHERE id = $1`,
        [id, handling.outcome, handling.reason, handling.billIds, handling.madeIds, handling.skippedFiles === null ? null : JSON.stringify(handling.skippedFiles), handling.replyState],
      );
      await sql(
        `UPDATE intake_address SET first_seen_at = COALESCE(first_seen_at, $2::timestamptz), last_seen_at = GREATEST(COALESCE(last_seen_at, $2::timestamptz), $2::timestamptz),
                state = CASE WHEN state = 'stopped' THEN state ELSE 'receiving' END
          WHERE id = $1 AND organisation_id = $3`,
        [address.id, mail.receivedAt, address.organisationId],
      );
      return "logged";
    });
  } catch (error) {
    if (error instanceof NotNow) return "not_now";
    throw error;
  }
}
