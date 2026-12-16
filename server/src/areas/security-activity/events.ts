import type pg from "pg";
import { brusselsDateTime } from "../../ports/clock.js";
import type { Cursor } from "./query.js";
import type { EventRow } from "./view.js";

/**
 * The reads of version 1's event_log (append-only, one row per write; security-roles.md R16), always inside ONE
 * organisation. `own_item`: the actor wrote the FIRST row of the same record, i.e. created it (W6 "acted on own item").
 */
export interface EventFilter {
  organisationId: string;
  /** The stored actions of the asked kind; null = every action. */
  actions: readonly string[] | null;
  /** A person id, or "tramp" for rows written by no person. */
  actor: string | null;
  affectedPerson: string | null;
  from: string | null;
  to: string | null;
  after: Cursor | null;
  limit: number;
}

interface DbRow {
  id: string;
  person_id: string | null;
  action: string;
  record_id: string;
  at: Date;
  at_micros: string;
  detail: Record<string, unknown>;
  own_item: boolean;
}

const SELECT = `SELECT e.id, e.person_id, e.action, e.record_id, e.at, (extract(epoch FROM e.at) * 1000000)::bigint::text AS at_micros, e.detail,
    (e.person_id IS NOT NULL AND e.person_id = (SELECT f.person_id FROM event_log f WHERE f.organisation_id = e.organisation_id
       AND f.record_id = e.record_id ORDER BY f.at, f.id LIMIT 1)) AS own_item
  FROM event_log e LEFT JOIN person p ON p.id = e.person_id AND p.organisation_id = e.organisation_id`;

export interface ReadRow extends EventRow {
  atMicros: string;
}

function rowOf(r: DbRow): ReadRow {
  return { id: r.id, person_id: r.person_id, action: r.action, record_id: r.record_id, at: brusselsDateTime(r.at), atMicros: r.at_micros, detail: r.detail, own_item: r.own_item };
}

/**
 * One batch, newest first: (at, id) strictly after the cursor. Entity scope, own item and the words (q) are applied in
 * the service: q must search the MASKED detail (security-roles.md R16, R17), which only exists once a row is read.
 */
export async function readEvents(pool: pg.Pool, f: EventFilter): Promise<ReadRow[]> {
  const rows = await pool.query<DbRow>(
    `SELECT * FROM (${SELECT}
      WHERE e.organisation_id = $1
        AND ($2::text[] IS NULL OR e.action = ANY($2::text[]))
        AND ($3::text IS NULL OR ($3 = 'tramp' AND e.person_id IS NULL) OR e.person_id = $3)
        AND ($4::text IS NULL OR e.record_id = $4 OR e.detail->>'affectedPersonId' = $4)
        AND ($5::date IS NULL OR (e.at AT TIME ZONE 'Europe/Brussels')::date >= $5::date)
        AND ($6::date IS NULL OR (e.at AT TIME ZONE 'Europe/Brussels')::date <= $6::date)
        AND ($7::bigint IS NULL OR (e.at, e.id) < ('epoch'::timestamptz + $7::bigint * interval '1 microsecond', $8::text))
    ) x ORDER BY x.at DESC, x.id DESC LIMIT $9`,
    [
      f.organisationId, f.actions, f.actor, f.affectedPerson, f.from, f.to,
      f.after?.atMicros ?? null, f.after?.id ?? null, f.limit,
    ],
  );
  return rows.rows.map(rowOf);
}

/** One row of the organisation by id, or null. */
export async function readEvent(pool: pg.Pool, organisationId: string, id: string): Promise<ReadRow | null> {
  const rows = await pool.query<DbRow>(`${SELECT} WHERE e.organisation_id = $1 AND e.id = $2`, [organisationId, id]);
  const r = rows.rows[0];
  return r === undefined ? null : rowOf(r);
}
