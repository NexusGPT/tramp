import type pg from "pg";
import { brusselsDateTime } from "../../../ports/clock.js";

/**
 * The `webhook`, `webhook_event` and `webhook_delivery` stores (developer-platform.md 5.5 to 5.7), tables of 0003.
 * Every statement names the organisation. 0003 types `secret_encrypted` as text (5.5: bytea): the sealed bytes are
 * written as base64. The notices and their deliveries are in delivery-store.ts.
 */
type Db = Pick<pg.Pool | pg.PoolClient, "query">;

export interface WebhookRow {
  id: string;
  organisationId: string;
  appId: string;
  endpointUrl: string;
  eventTypes: string[];
  extraHeaders: Record<string, string>;
  secretEncrypted: Buffer;
  state: "pending_verification" | "active" | "inactive";
  challengeSha256: string | null;
  createdAt: string;
  updatedAt: string;
}

const COLUMNS = "id, organisation_id, app_id, endpoint_url, event_types, extra_headers, secret_encrypted, state, challenge_sha256, created_at, updated_at";

interface Raw {
  id: string; organisation_id: string; app_id: string; endpoint_url: string; event_types: string[]; extra_headers: Record<string, string>;
  secret_encrypted: string; state: WebhookRow["state"]; challenge_sha256: string | null; created_at: Date; updated_at: Date;
}

const toRow = (r: Raw): WebhookRow => ({
  id: r.id, organisationId: r.organisation_id, appId: r.app_id, endpointUrl: r.endpoint_url, eventTypes: r.event_types,
  extraHeaders: r.extra_headers ?? {}, secretEncrypted: Buffer.from(r.secret_encrypted, "base64"), state: r.state, challengeSha256: r.challenge_sha256,
  createdAt: brusselsDateTime(r.created_at), updatedAt: brusselsDateTime(r.updated_at),
});

export async function insertWebhook(db: Db, w: WebhookRow): Promise<WebhookRow> {
  const res = await db.query<Raw>(`INSERT INTO webhook (${COLUMNS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING ${COLUMNS}`, [
    w.id, w.organisationId, w.appId, w.endpointUrl, w.eventTypes, JSON.stringify(w.extraHeaders), w.secretEncrypted.toString("base64"), w.state, w.challengeSha256, w.createdAt, w.updatedAt,
  ]);
  return toRow(res.rows[0] as Raw);
}

export async function getWebhook(db: Db, organisationId: string, id: string, lock = false): Promise<WebhookRow | null> {
  const res = await db.query<Raw>(`SELECT ${COLUMNS} FROM webhook WHERE organisation_id = $1 AND id = $2${lock ? " FOR UPDATE" : ""}`, [organisationId, id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** One page of the organisation's subscriptions, by id (keyset). */
export async function listWebhooks(db: Db, organisationId: string, q: { after: string | null; pageSize: number }): Promise<WebhookRow[]> {
  const res = await db.query<Raw>(
    `SELECT ${COLUMNS} FROM webhook WHERE organisation_id = $1 AND ($2::text IS NULL OR id > $2) ORDER BY id LIMIT $3`,
    [organisationId, q.after, q.pageSize],
  );
  return res.rows.map(toRow);
}

/** Deletes one subscription and its delivery log; answers false when the organisation holds no such subscription. */
export async function deleteWebhook(db: Db, organisationId: string, id: string): Promise<boolean> {
  await db.query(`DELETE FROM webhook_delivery WHERE webhook_id IN (SELECT id FROM webhook WHERE organisation_id = $1 AND id = $2)`, [organisationId, id]);
  return ((await db.query(`DELETE FROM webhook WHERE organisation_id = $1 AND id = $2`, [organisationId, id])).rowCount ?? 0) === 1;
}

/** Activates a pending subscription: state `active`, the challenge forgotten. */
export async function activateWebhook(db: Db, organisationId: string, id: string, at: string): Promise<WebhookRow> {
  const res = await db.query<Raw>(
    `UPDATE webhook SET state = 'active', challenge_sha256 = NULL, updated_at = $3 WHERE organisation_id = $1 AND id = $2 RETURNING ${COLUMNS}`,
    [organisationId, id, at],
  );
  return toRow(res.rows[0] as Raw);
}

/** The ACTIVE (verified, DEV-19) subscriptions of the organisation listing `type`, and of one app when named. */
export async function activeSubscriptionsFor(db: Db, organisationId: string, type: string, appId: string | null): Promise<WebhookRow[]> {
  const res = await db.query<Raw>(
    `SELECT ${COLUMNS} FROM webhook WHERE organisation_id = $1 AND state = 'active' AND $2 = ANY(event_types) AND ($3::text IS NULL OR app_id = $3) ORDER BY id`,
    [organisationId, type, appId],
  );
  return res.rows.map(toRow);
}
