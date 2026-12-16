import type pg from "pg";
import { brusselsDateTime } from "../../../ports/clock.js";
import { objectIdsOf } from "../domain/webhook.js";

/**
 * The `webhook_event` and `webhook_delivery` stores (developer-platform.md 5.6, 5.7), tables of 0003. Every statement
 * names the organisation. A delivery names its notice, so the `webhook_event` row is written first (ensureEvent).
 */
type Db = Pick<pg.Pool | pg.PoolClient, "query">;

/** One attempt of one notice (5.7). Kept 30 days (DEV_DELIVERY_LOG_DAYS). */
export interface DeliveryRow {
  id: string;
  organisationId: string;
  webhookId: string;
  eventId: string;
  attempt: number;
  sentAt: string;
  statusCode: number | null;
  durationMs: number;
  outcome: "ok" | "failed" | "retrying" | "gave_up";
  nextAt: string | null;
}

export async function insertDelivery(db: Db, d: DeliveryRow): Promise<void> {
  await db.query(
    `INSERT INTO webhook_delivery (id, organisation_id, webhook_id, event_id, attempt, sent_at, status_code, duration_ms, outcome, next_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [d.id, d.organisationId, d.webhookId, d.eventId, d.attempt, d.sentAt, d.statusCode, d.durationMs, d.outcome, d.nextAt],
  );
}

/** The notice row a delivery points to (5.6): written once per notice id, never changed. */
export async function ensureEvent(db: Db, n: { id: string; organisationId: string; entityId?: string | null; type: string; object: Record<string, unknown>; eventLogId?: string | null; createdAt: string }): Promise<void> {
  await db.query(
    `INSERT INTO webhook_event (id, organisation_id, entity_id, type, object, event_log_id, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
    [n.id, n.organisationId, n.entityId ?? null, n.type, JSON.stringify(n.object), n.eventLogId ?? null, n.createdAt],
  );
}

/** A delivery as listDeliveries answers it (lead's ruling of 16 Dec, additive): its notice's type and the object's ids. */
export type DeliveryView = DeliveryRow & { eventType: string; objectIds: Record<string, string> };

/** The deliveries of one subscription since `since`, newest first, one page (section 4.2, DEV-25), with their notice's type and ids. */
export async function listDeliveries(db: Db, organisationId: string, webhookId: string, q: { since: string; pageSize: number }): Promise<DeliveryView[]> {
  const res = await db.query<{ id: string; webhook_id: string; event_id: string; attempt: number; sent_at: Date; status_code: string | number | null; duration_ms: string | number; outcome: DeliveryRow["outcome"]; next_at: Date | null; type: string; object: unknown }>(
    `SELECT d.id, d.webhook_id, d.event_id, d.attempt, d.sent_at, d.status_code, d.duration_ms, d.outcome, d.next_at, e.type, e.object
     FROM webhook_delivery d JOIN webhook_event e ON e.id = d.event_id AND e.organisation_id = d.organisation_id
     WHERE d.organisation_id = $1 AND d.webhook_id = $2 AND d.sent_at >= $3 ORDER BY d.sent_at DESC, d.id LIMIT $4`,
    [organisationId, webhookId, q.since, q.pageSize],
  );
  return res.rows.map((r) => ({
    id: r.id, organisationId, webhookId: r.webhook_id, eventId: r.event_id, attempt: Number(r.attempt), sentAt: brusselsDateTime(r.sent_at),
    statusCode: r.status_code === null ? null : Number(r.status_code), durationMs: Number(r.duration_ms), outcome: r.outcome,
    nextAt: r.next_at === null ? null : brusselsDateTime(r.next_at), eventType: r.type, objectIds: objectIdsOf(r.object),
  }));
}
