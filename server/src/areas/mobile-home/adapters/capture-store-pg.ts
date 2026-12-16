import type pg from "pg";
import { newId, withTransaction, type CoreDatabase } from "../../../core/index.js";
import type { CaptureOutcome } from "../domain/capture.js";
import type { CaptureRecord, FindCaptureByClientId, InsertCapture, MoveCapture } from "../ports.js";

/**
 * The `capture` table of migration 0003 (mobile-app.md 5.1; unique (person_id, client_capture_id)) and the
 * capture's document row (version 1's document, with 0004's sha256). Columns follow the generator's convention.
 */
const COLUMNS = [
  "id", "organisation_id", "entity_id", "person_id", "sent_by", "document_id", "client_capture_id", "source", "taken_at",
  "received_at", "outcome", "subject_type", "subject_id", "looking_until", "target_subject_type", "target_subject_id",
  "found_details", "wanted_count", "found_count", "auto_taken", "reader", "file_key",
] as const;
const UTC = (c: string) => `to_char(${c} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS ${c}`;
const SELECT = `SELECT id, organisation_id, entity_id, person_id, sent_by, document_id, client_capture_id, source, ${UTC("taken_at")}, ${UTC("received_at")},
  outcome, subject_type, subject_id, to_char(looking_until, 'YYYY-MM-DD') AS looking_until, target_subject_type, target_subject_id,
  found_details, wanted_count, found_count, auto_taken, reader, file_key FROM capture`;

type Row = Record<(typeof COLUMNS)[number], unknown>;
type Q = Pick<pg.Pool | pg.PoolClient, "query">;
const text = (v: unknown) => (v === null ? null : String(v));
function recordOf(r: Row): CaptureRecord {
  return {
    id: String(r.id), organisationId: String(r.organisation_id), entityId: text(r.entity_id), personId: String(r.person_id),
    sentBy: String(r.sent_by), documentId: String(r.document_id), fileKey: String(r.file_key), clientCaptureId: String(r.client_capture_id),
    source: r.source as CaptureRecord["source"], takenAt: String(r.taken_at), receivedAt: String(r.received_at),
    outcome: r.outcome as CaptureOutcome, subjectType: text(r.subject_type), subjectId: text(r.subject_id),
    lookingUntil: String(r.looking_until), targetSubjectType: text(r.target_subject_type), targetSubjectId: text(r.target_subject_id),
    foundDetails: r.found_details as CaptureRecord["foundDetails"], wantedCount: Number(r.wanted_count), foundCount: Number(r.found_count),
    autoTaken: r.auto_taken === true, reader: String(r.reader),
  };
}
const byClient = async (q: Q, personId: string, clientCaptureId: string) => (await q.query<Row>(`${SELECT} WHERE person_id = $1 AND client_capture_id = $2`, [personId, clientCaptureId])).rows[0];

export function pgCaptureStore(db: CoreDatabase): { find: FindCaptureByClientId; insert: InsertCapture; move: MoveCapture } {
  return {
    find: { execute: async (q) => { const r = await byClient(db.pool, q.personId, q.clientCaptureId); return r ? recordOf(r) : null; } },
    // One capture AND one document per (person, client capture id): a lock on the pair, a read, then both rows in
    // one transaction; the loser of a race finds the winner's row and writes nothing.
    insert: {
      execute: (c, d) => withTransaction(db, async (client) => {
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`capture:${c.personId}:${c.clientCaptureId}`]);
        if (await byClient(client, c.personId, c.clientCaptureId)) return "duplicate" as const;
        await client.query(
          `INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, read, created_by, created_at, sha256)
           VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, $9)`,
          [d.id, d.entityId, d.fileKey, d.fileName, d.contentType, d.source, d.personId, d.at, d.sha256],
        );
        const values = [c.id, c.organisationId, c.entityId, c.personId, c.sentBy, c.documentId, c.clientCaptureId, c.source, c.takenAt,
          c.receivedAt, c.outcome, c.subjectType, c.subjectId, c.lookingUntil, c.targetSubjectType, c.targetSubjectId,
          JSON.stringify(c.foundDetails), c.wantedCount, c.foundCount, c.autoTaken, c.reader, c.fileKey];
        await client.query(`INSERT INTO capture (${COLUMNS.join(", ")}) VALUES (${values.map((_, i) => `$${i + 1}`).join(", ")})`, values);
        return "inserted" as const;
      }),
    },
    move: { execute: (q) => moveCapture(db, q) },
  };
}

/** One capture of the organisation by id; the core's scope resolver has already checked the caller may see it. */
export async function captureById(db: CoreDatabase, q: { id: string; organisationId: string }): Promise<CaptureRecord | null> {
  const r = (await db.pool.query<Row>(`${SELECT} WHERE id = $1 AND organisation_id = $2`, [q.id, q.organisationId])).rows[0];
  return r ? recordOf(r) : null;
}

/** The person's captures, newest first, one page of 50 after a cursor (the last id of the page before). */
export async function capturesOf(db: CoreDatabase, q: { personId: string; outcome: CaptureOutcome | null; from: string | null; cursor: string | null }): Promise<CaptureRecord[]> {
  const r = await db.pool.query<Row>(
    `${SELECT} WHERE person_id = $1 AND ($2::text IS NULL OR outcome = $2) AND ($3::date IS NULL OR received_at >= $3::date)
       AND ($4::text IS NULL OR (received_at, id) < (SELECT c.received_at, c.id FROM capture c WHERE c.id = $4 AND c.person_id = $1))
     ORDER BY received_at DESC, id DESC LIMIT 50`,
    [q.personId, q.outcome, q.from, q.cursor],
  );
  return r.rows.map(recordOf);
}

/** A new outcome of one capture, guarded by the outcome it was read with (two taps: the second answers false). */
export async function moveCapture(db: CoreDatabase, q: { id: string; from: CaptureOutcome; to: CaptureOutcome; subjectType: string | null; subjectId: string | null; entityId: string | null }): Promise<boolean> {
  const r = await db.pool.query(`UPDATE capture SET outcome = $3, subject_type = $4, subject_id = $5, entity_id = coalesce($6, entity_id) WHERE id = $1 AND outcome = $2`,
    [q.id, q.from, q.to, q.subjectType, q.subjectId, q.entityId]);
  return (r.rowCount ?? 0) === 1;
}

/**
 * Deletes a capture attached to nothing, and its document unless another record still points at it: the document
 * delete runs under a savepoint, and a foreign key of any table that holds the document (a VAT check, a pair, a
 * declaration, …) keeps the document instead of failing the delete. Nothing is left pointing at a missing row.
 */
export async function deleteLooseCapture(db: CoreDatabase, q: { id: string; from: CaptureOutcome }): Promise<boolean> {
  return withTransaction(db, async (client) => {
    // guarded by the outcome it was read with: a pay-back tap that claimed the capture meanwhile keeps it
    const gone = await client.query<{ document_id: string }>(`DELETE FROM capture WHERE id = $1 AND subject_id IS NULL AND outcome = $2 RETURNING document_id`, [q.id, q.from]);
    const doc = gone.rows[0]?.document_id;
    if (doc === undefined) return false;
    await client.query("SAVEPOINT capture_document");
    try {
      await client.query(`DELETE FROM document WHERE id = $1`, [doc]);
      await client.query("RELEASE SAVEPOINT capture_document");
    } catch (error) {
      if ((error as { code?: string }).code !== "23503") throw error;
      await client.query("ROLLBACK TO SAVEPOINT capture_document");
    }
    return true;
  });
}

/** The pay-back a tap claimed: its id, written only on the capture this tap moved to pay_back_drafted. */
export async function setDraftedPayBack(db: CoreDatabase, q: { id: string; payBackId: string }): Promise<boolean> {
  const r = await db.pool.query(`UPDATE capture SET subject_type = 'pay_back', subject_id = $2 WHERE id = $1 AND outcome = 'pay_back_drafted' AND subject_id IS NULL`, [q.id, q.payBackId]);
  return (r.rowCount ?? 0) === 1;
}

/**
 * One tap at a time on a capture whose move asks another part (retry asks expenses.match, pay-back asks
 * payBacks.draftFromReceipt): a lock per capture held for the whole tap, taken without waiting. A second tap meanwhile
 * gets `busy` and asks nothing. The lock holds no row, so the other part's own writes never wait on it.
 */
export async function oneTapAtATime<T>(db: CoreDatabase, captureId: string, tap: () => Promise<T>): Promise<{ busy: true } | { busy: false; value: T }> {
  return withTransaction(db, async (client) => {
    const got = (await client.query<{ got: boolean }>(`SELECT pg_try_advisory_xact_lock(hashtext($1)) AS got`, [`capture-tap:${captureId}`])).rows[0]?.got === true;
    if (!got) return { busy: true as const };
    return { busy: false as const, value: await tap() };
  });
}

/** The event_log action a pay-back tap writes with its claim: when the draft started, and the outcome it left. */
export const DRAFTING_EVENT = "capture.pay_back_drafting";

/**
 * A pay-back tap's claim: the capture moves to pay_back_drafted (guarded by the outcome it was read with) and, in the
 * same transaction, an event_log row records when and from which outcome, so a draft left behind by a stopped
 * service can be given back (releaseStaleDrafts). The capture table has no time column for it.
 */
export async function claimForPayBack(db: CoreDatabase, q: { id: string; from: CaptureOutcome; organisationId: string; personId: string }): Promise<boolean> {
  return withTransaction(db, async (client) => {
    const moved = await client.query(`UPDATE capture SET outcome = 'pay_back_drafted', subject_type = NULL, subject_id = NULL WHERE id = $1 AND outcome = $2`, [q.id, q.from]);
    if ((moved.rowCount ?? 0) !== 1) return false;
    await client.query(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES ($1, $2, $3, $4, $5, now(), $6)`,
      [newId("event_log"), q.organisationId, q.personId, DRAFTING_EVENT, q.id, JSON.stringify({ from: q.from })]);
    return true;
  });
}

/**
 * Gives back every capture (or the one named) still drafting a pay-back, with no pay-back linked, whose last claim
 * is older than `minutes` (or has no claim row): back to the outcome the claim left (looking or not_read), no
 * subject. Guarded like a move: a tap that links its draft at the same moment wins or loses as a whole. Returns the
 * ids given back.
 */
export async function releaseStaleDrafts(db: CoreDatabase, q: { id: string | null; minutes: number }): Promise<string[]> {
  const r = await db.pool.query<{ id: string }>(
    `UPDATE capture c SET subject_type = NULL, subject_id = NULL,
       outcome = coalesce((SELECT CASE WHEN e.detail ->> 'from' IN ('looking', 'not_read') THEN e.detail ->> 'from' END
                           FROM event_log e WHERE e.record_id = c.id AND e.action = $3 ORDER BY e.at DESC LIMIT 1), 'looking')
     WHERE c.outcome = 'pay_back_drafted' AND c.subject_id IS NULL AND ($1::text IS NULL OR c.id = $1)
       AND NOT EXISTS (SELECT 1 FROM event_log e WHERE e.record_id = c.id AND e.action = $3 AND e.at > now() - make_interval(mins => $2::int))
     RETURNING c.id`,
    [q.id, q.minutes, DRAFTING_EVENT],
  );
  return r.rows.map((x) => x.id);
}
