import type pg from "pg";
import { brusselsDateTime } from "../../../ports/clock.js";
import { hasStore, requireStore, sqlOf } from "../db.js";

/**
 * The `share` store (docs/spec/dashboards.md section 5, prefix shr_). Migration 0003 has no table for it yet
 * (contract-fix-v2 adds it): every call first asks requireStore, so a route answers 501 naming the store. Columns
 * follow the generator convention (server/src/db/schema-v2/map.ts header): one snake_case column per field.
 */
export interface Share {
  id: string;
  organisationId: string;
  subjectType: "report" | "dashboard" | "workbook";
  subjectId: string;
  access: "view" | "edit";
  recipientPersonId: string;
  sharedBy: string;
  accessMode: "sender_view" | "own_permissions";
  createdAt: string;
  removedAt: string | null;
}

interface ShareRowDb {
  id: string;
  organisation_id: string;
  subject_type: Share["subjectType"];
  subject_id: string;
  access: Share["access"];
  recipient_person_id: string;
  shared_by: string;
  access_mode: Share["accessMode"];
  created_at: Date;
  removed_at: Date | null;
}

const COLS = "id, organisation_id, subject_type, subject_id, access, recipient_person_id, shared_by, access_mode, created_at, removed_at";

function shareOf(r: ShareRowDb): Share {
  return {
    id: r.id,
    organisationId: r.organisation_id,
    subjectType: r.subject_type,
    subjectId: r.subject_id,
    access: r.access,
    recipientPersonId: r.recipient_person_id,
    sharedBy: r.shared_by,
    accessMode: r.access_mode,
    createdAt: brusselsDateTime(r.created_at),
    removedAt: r.removed_at === null ? null : brusselsDateTime(r.removed_at),
  };
}

export async function insertShares(pool: pg.Pool | pg.PoolClient, owner: pg.Pool, shares: readonly Share[]): Promise<void> {
  await requireStore(owner, "share");
  const sql = sqlOf(pool);
  for (const s of shares) {
    await sql(`INSERT INTO share (${COLS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, NULL)`, [
      s.id, s.organisationId, s.subjectType, s.subjectId, s.access, s.recipientPersonId, s.sharedBy, s.accessMode, s.createdAt,
    ]);
  }
}

/** The live shares of a subject (removed ones left out). */
export async function sharesOfSubject(pool: pg.Pool, organisationId: string, subjectType: string, subjectId: string): Promise<Share[]> {
  await requireStore(pool, "share");
  const rows = await sqlOf(pool)<ShareRowDb>(
    `SELECT ${COLS} FROM share WHERE organisation_id = $1 AND subject_type = $2 AND subject_id = $3 AND removed_at IS NULL ORDER BY created_at, id`,
    [organisationId, subjectType, subjectId],
  );
  return rows.map(shareOf);
}

/**
 * The live share of a subject to one recipient, or null. With no share table there is no share: this read is the
 * one used by scope checks, which must keep working for the owner while the store is missing.
 */
export async function liveShareTo(pool: pg.Pool, organisationId: string, subjectType: string, subjectId: string, personId: string): Promise<Share | null> {
  if (!(await hasStore(pool, "share"))) return null;
  const rows = await sqlOf(pool)<ShareRowDb>(
    `SELECT ${COLS} FROM share WHERE organisation_id = $1 AND subject_type = $2 AND subject_id = $3 AND recipient_person_id = $4 AND removed_at IS NULL ORDER BY created_at LIMIT 1`,
    [organisationId, subjectType, subjectId, personId],
  );
  return rows[0] === undefined ? null : shareOf(rows[0]);
}

/** The dashboards shared with a person (live shares only); [] with no share table, for listDashboards' owner part. */
export async function dashboardIdsSharedWith(pool: pg.Pool, organisationId: string, personId: string): Promise<string[]> {
  if (!(await hasStore(pool, "share"))) return [];
  const rows = await sqlOf(pool)<{ subject_id: string }>(
    `SELECT DISTINCT subject_id FROM share WHERE organisation_id = $1 AND recipient_person_id = $2 AND subject_type = 'dashboard' AND removed_at IS NULL`,
    [organisationId, personId],
  );
  return rows.map((r) => r.subject_id);
}

export async function findShare(pool: pg.Pool, organisationId: string, id: string): Promise<Share | null> {
  await requireStore(pool, "share");
  const rows = await sqlOf(pool)<ShareRowDb>(`SELECT ${COLS} FROM share WHERE id = $1 AND organisation_id = $2`, [id, organisationId]);
  return rows[0] === undefined ? null : shareOf(rows[0]);
}

export async function markShareRemoved(pool: pg.Pool, id: string, at: string): Promise<void> {
  await requireStore(pool, "share");
  await sqlOf(pool)(`UPDATE share SET removed_at = $2::timestamptz WHERE id = $1 AND removed_at IS NULL`, [id, at]);
}
