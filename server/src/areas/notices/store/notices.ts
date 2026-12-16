import type pg from "pg";
import type { Group } from "../domain/catalogue.js";

/** One row of `notice` (0003), as the area reads it. Every query names the organisation (tenant scope). */
export interface NoticeRow {
  id: string;
  organisationId: string;
  entityId: string | null;
  recipientPersonId: string | null;
  kind: string;
  group: Group;
  subjectType: string;
  subjectId: string | null;
  facts: Record<string, unknown>;
  linkPath: string;
  linkExpiresAt: string;
  mandatory: boolean;
  dedupeKey: string;
  createdAt: string;
  readAt: string | null;
}
const COLUMNS = `id, organisation_id AS "organisationId", entity_id AS "entityId", recipient_person_id AS "recipientPersonId", kind,
  "group", subject_type AS "subjectType", subject_id AS "subjectId", facts, link_path AS "linkPath",
  link_expires_at AS "linkExpiresAt", mandatory, dedupe_key AS "dedupeKey", created_at AS "createdAt", read_at AS "readAt"`;
type Db = Pick<pg.Pool | pg.PoolClient, "query">;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : (v as string | null));
const norm = (r: NoticeRow): NoticeRow => ({ ...r, linkExpiresAt: iso(r.linkExpiresAt) as string, createdAt: iso(r.createdAt) as string, readAt: iso(r.readAt) });

export type NewNotice = Omit<NoticeRow, "readAt"> & { sentByArea: string };

/**
 * Writes the notice once per (organisation, dedupe key) (rule 7.8, NOTE-07). 0003 has no unique key on
 * dedupe_key: a transaction-scoped advisory lock on the pair serialises two writers, then the row is read before
 * the insert. Must run inside the caller's transaction (`db` is its client).
 */
export async function insertNoticeOnce(db: pg.PoolClient, n: NewNotice): Promise<{ row: NoticeRow; created: boolean }> {
  await db.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`notice:${n.organisationId}:${n.dedupeKey}`]);
  const found = await db.query<NoticeRow>(`SELECT ${COLUMNS} FROM notice WHERE organisation_id = $1 AND dedupe_key = $2`, [n.organisationId, n.dedupeKey]);
  if (found.rows[0]) return { row: norm(found.rows[0]), created: false };
  const inserted = await db.query<NoticeRow>(
    `INSERT INTO notice (id, organisation_id, entity_id, recipient_kind, recipient_person_id, recipient_channel_rule_id, kind, "group", subject_type,
       subject_id, facts, link_path, link_kind, link_file_key, link_expires_at, mandatory, dedupe_key, sent_by_area, created_at, read_at)
     VALUES ($1, $2, $3, 'person', $4, NULL, $5, $6, $7, $8, $9, $10, 'screen', NULL, $11, $12, $13, $14, $15, NULL)
     RETURNING ${COLUMNS}`,
    [n.id, n.organisationId, n.entityId, n.recipientPersonId, n.kind, n.group, n.subjectType, n.subjectId, JSON.stringify(n.facts), n.linkPath, n.linkExpiresAt, n.mandatory, n.dedupeKey, n.sentByArea, n.createdAt],
  );
  return { row: norm(inserted.rows[0] as NoticeRow), created: true };
}

/** The person's notices, newest first; entity-bound notices only for entities in scope (rule 7.12). */
export async function listForPerson(
  db: Db,
  q: { organisationId: string; personId: string; entityIds: readonly string[]; group: Group | null; unreadOnly: boolean; before: string | null; limit: number },
): Promise<NoticeRow[]> {
  const r = await db.query<NoticeRow>(
    `SELECT ${COLUMNS} FROM notice WHERE organisation_id = $1 AND recipient_person_id = $2
       AND (entity_id IS NULL OR entity_id = ANY($3)) AND ($4::text IS NULL OR "group" = $4) AND (NOT $5 OR read_at IS NULL)
       AND ($6::timestamptz IS NULL OR created_at < $6) ORDER BY created_at DESC, id DESC LIMIT $7`,
    [q.organisationId, q.personId, q.entityIds, q.group, q.unreadOnly, q.before, q.limit],
  );
  return r.rows.map(norm);
}

export async function unreadCount(db: Db, q: { organisationId: string; personId: string; entityIds: readonly string[] }): Promise<number> {
  const r = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM notice WHERE organisation_id = $1 AND recipient_person_id = $2 AND read_at IS NULL AND (entity_id IS NULL OR entity_id = ANY($3))`,
    [q.organisationId, q.personId, q.entityIds],
  );
  return r.rows[0]?.n ?? 0;
}

/** Marks the person's own notices read; answers the ids it marked (another person's id marks nothing). */
export async function markRead(db: Db, q: { organisationId: string; personId: string; ids: readonly string[] | "all"; at: string }): Promise<string[]> {
  const r = await db.query<{ id: string }>(
    `UPDATE notice SET read_at = $4 WHERE organisation_id = $1 AND recipient_person_id = $2 AND read_at IS NULL AND ($3::text[] IS NULL OR id = ANY($3)) RETURNING id`,
    [q.organisationId, q.personId, q.ids === "all" ? null : q.ids, q.at],
  );
  return r.rows.map((x) => x.id);
}

export async function noticeById(db: Db, q: { organisationId: string; id: string }): Promise<NoticeRow | null> {
  const r = await db.query<NoticeRow>(`SELECT ${COLUMNS} FROM notice WHERE organisation_id = $1 AND id = $2`, [q.organisationId, q.id]);
  return r.rows[0] ? norm(r.rows[0]) : null;
}

/** Ids of notices owned by other people among `ids` (markNoticesRead answers not_found for them). */
export async function foreignIds(db: Db, q: { organisationId: string; personId: string; ids: readonly string[] }): Promise<string[]> {
  const r = await db.query<{ id: string }>(`SELECT id FROM notice WHERE organisation_id = $1 AND id = ANY($2) AND recipient_person_id = $3`, [q.organisationId, q.ids, q.personId]);
  const own = new Set(r.rows.map((x) => x.id));
  return q.ids.filter((id) => !own.has(id));
}
