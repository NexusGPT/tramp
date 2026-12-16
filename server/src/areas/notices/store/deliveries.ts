import type pg from "pg";
import type { Channel } from "../domain/catalogue.js";

export type DeliveryState = "queued" | "sent" | "failed" | "skipped_person_off" | "skipped_org_off" | "skipped_no_target" | "held_for_digest";
/** One row of `notice_delivery` (0003). */
export interface DeliveryRow {
  id: string;
  organisationId: string;
  noticeId: string;
  channel: Channel;
  target: string;
  state: DeliveryState;
  attempts: number;
  providerMessageId: string | null;
  errorCode: string | null;
  sentAt: string | null;
}
const COLUMNS = `d.id, d.organisation_id AS "organisationId", d.notice_id AS "noticeId", d.channel, d.target, d.state, d.attempts,
  d.provider_message_id AS "providerMessageId", d.error_code AS "errorCode", d.sent_at AS "sentAt"`;
type Db = Pick<pg.Pool | pg.PoolClient, "query">;
/** pg answers a bigint as text: the attempt count is read back as a number. */
const norm = (r: DeliveryRow): DeliveryRow => ({ ...r, attempts: Number(r.attempts), sentAt: r.sentAt === null ? null : new Date(r.sentAt).toISOString() });

/** Writes the deliveries of a new notice. A skipped channel with no target is filed with target "none". */
export async function insertDeliveries(db: Db, rows: readonly Omit<DeliveryRow, "providerMessageId" | "errorCode" | "sentAt">[]): Promise<void> {
  for (const d of rows) {
    await db.query(
      `INSERT INTO notice_delivery (id, organisation_id, notice_id, channel, target, state, attempts, provider_message_id, error_code, sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, NULL, NULL)`,
      [d.id, d.organisationId, d.noticeId, d.channel, d.target, d.state, d.attempts],
    );
  }
}

export async function deliveriesOf(db: Db, q: { organisationId: string; noticeId: string }): Promise<DeliveryRow[]> {
  const r = await db.query<DeliveryRow>(`SELECT ${COLUMNS} FROM notice_delivery d WHERE d.organisation_id = $1 AND d.notice_id = $2 ORDER BY d.channel`, [q.organisationId, q.noticeId]);
  return r.rows.map(norm);
}

export async function deliveryById(db: Db, q: { organisationId: string; id: string }): Promise<DeliveryRow | null> {
  const r = await db.query<DeliveryRow>(`SELECT ${COLUMNS} FROM notice_delivery d WHERE d.organisation_id = $1 AND d.id = $2`, [q.organisationId, q.id]);
  return r.rows[0] ? norm(r.rows[0]) : null;
}

/** Records one attempt's outcome; `attempts` counts every try (at most NOTICE_MAX_ATTEMPTS). */
export async function recordAttempt(db: Db, q: { organisationId: string; id: string; state: "sent" | "failed" | "queued"; providerMessageId: string | null; errorCode: string | null; at: string }): Promise<void> {
  await db.query(
    `UPDATE notice_delivery SET state = $3, attempts = attempts + 1, provider_message_id = coalesce($4, provider_message_id),
       error_code = $5, sent_at = CASE WHEN $3 = 'sent' THEN $6::timestamptz ELSE sent_at END
     WHERE organisation_id = $1 AND id = $2`,
    [q.organisationId, q.id, q.state, q.providerMessageId, q.errorCode, q.at],
  );
}

/** Puts a failed delivery back in the queue for a resend (NOTE-43): its attempt count starts again. */
export async function requeue(db: Db, q: { organisationId: string; id: string }): Promise<void> {
  await db.query(`UPDATE notice_delivery SET state = 'queued', attempts = 0, error_code = NULL WHERE organisation_id = $1 AND id = $2`, [q.organisationId, q.id]);
}

/** Deliveries of the organisation for the delivery log (screen 4.8), newest notice first. */
export async function listDeliveries(
  db: Db,
  q: { organisationId: string; entityIds: readonly string[]; personId: string | null; kind: string | null; channel: string | null; state: string | null; from: string | null; to: string | null },
): Promise<Array<DeliveryRow & { kind: string; recipientPersonId: string | null; createdAt: string }>> {
  const r = await db.query<DeliveryRow & { kind: string; recipientPersonId: string | null; createdAt: string }>(
    `SELECT ${COLUMNS}, n.kind, n.recipient_person_id AS "recipientPersonId", n.created_at AS "createdAt"
     FROM notice_delivery d JOIN notice n ON n.id = d.notice_id AND n.organisation_id = d.organisation_id
     WHERE d.organisation_id = $1 AND (n.entity_id IS NULL OR n.entity_id = ANY($2)) AND ($3::text IS NULL OR n.recipient_person_id = $3)
       AND ($4::text IS NULL OR n.kind = $4) AND ($5::text IS NULL OR d.channel = $5) AND ($6::text IS NULL OR d.state = $6)
       AND ($7::timestamptz IS NULL OR n.created_at >= $7) AND ($8::timestamptz IS NULL OR n.created_at < $8)
     ORDER BY n.created_at DESC, d.id LIMIT 500`,
    [q.organisationId, q.entityIds, q.personId, q.kind, q.channel, q.state, q.from, q.to],
  );
  return r.rows.map((x) => ({ ...x, ...norm(x), createdAt: new Date(x.createdAt).toISOString() }));
}

/** Failed deliveries still under the attempt cap, for the retry job (every minute, safe to run twice). */
export async function retryable(db: Db, q: { maxAttempts: number; limit: number }): Promise<DeliveryRow[]> {
  const r = await db.query<DeliveryRow>(
    `SELECT ${COLUMNS} FROM notice_delivery d WHERE d.state IN ('failed', 'queued') AND d.attempts < $1 ORDER BY d.id LIMIT $2`,
    [q.maxAttempts, q.limit],
  );
  return r.rows.map(norm);
}
