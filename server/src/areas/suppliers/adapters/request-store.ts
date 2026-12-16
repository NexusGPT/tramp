import type pg from "pg";

type Db = pg.Pool | pg.PoolClient;

/**
 * A supplier request is an `outside_message` (notifications.md 5.13: version 1's `request` table, extended) of kind
 * `supplier_request`, and its one-use `tap_token` (5.12), with the columns of migration 0004. Only the hash of a token
 * is stored. `request` has no organisation column: every read reaches the organisation through the entity.
 */
export interface DraftRow {
  id: string;
  entityId: string;
  supplierId: string;
  toAddress: string;
  fromMailbox: string;
  subjectLine: string;
  text: string;
  asks: string[];
  state: string;
}

export async function insertDraft(db: Db, d: DraftRow): Promise<void> {
  // supplier_email, from_mailbox, subject and body are version 1's columns, kept filled as the 5.13 twins for its readers.
  await db.query(
    `INSERT INTO request (id, entity_id, kind, subject_type, subject_id, channel, to_address, supplier_email, from_mailbox,
       subject_line, subject, text, body, asks, state, drafted_by)
     VALUES ($1, $2, 'supplier_request', 'supplier', $3, 'email', $4, $4, $5, $6, $6, $7, $7, $8, 'draft', 'person')`,
    [d.id, d.entityId, d.supplierId, d.toAddress, d.fromMailbox, d.subjectLine, d.text, JSON.stringify(d.asks)],
  );
}

export async function getDraft(db: Db, organisationId: string, supplierId: string, id: string): Promise<DraftRow | null> {
  const r = await db.query<DraftRow>(
    `SELECT id, entity_id AS "entityId", subject_id AS "supplierId", to_address AS "toAddress", from_mailbox AS "fromMailbox",
            subject_line AS "subjectLine", text, asks, state
       FROM request WHERE entity_id IN (SELECT id FROM entity WHERE organisation_id = $1)
        AND subject_type = 'supplier' AND subject_id = $2 AND id = $3 AND kind = 'supplier_request' FOR UPDATE`,
    [organisationId, supplierId, id],
  );
  return r.rows[0] ?? null;
}

/** The send: the draft becomes `sent` with its link's hash and end, by the person who tapped. */
export async function markSent(db: Db, a: { id: string; sentBy: string; sentAt: string; linkSha256: string | null; expiresAt: string | null; providerMessageId: string }): Promise<void> {
  await db.query(
    `UPDATE request SET state = 'sent', sent_by = $2, sent_at = $3, link_token_sha256 = $4, expires_at = $5, provider_message_id = $6 WHERE id = $1`,
    [a.id, a.sentBy, a.sentAt, a.linkSha256, a.expiresAt, a.providerMessageId],
  );
}

export async function insertTap(db: Db, t: { sha256: string; personId: string; supplierId: string; outsideMessageId: string; expiresAt: string; createdAt: string }): Promise<void> {
  await db.query(
    `INSERT INTO tap_token (token_sha256, person_id, subject_type, subject_id, outside_message_id, expires_at, created_at)
     VALUES ($1, $2, 'supplier', $3, $4, $5, $6)`,
    [t.sha256, t.personId, t.supplierId, t.outsideMessageId, t.expiresAt, t.createdAt],
  );
}

/**
 * Uses a tap token once (notifications.md 5.12): it must be this person's, for this draft and supplier, unused and
 * unexpired. The use is written in the same transaction as the send. False when any of these fails.
 */
export async function useTap(db: Db, t: { sha256: string; personId: string; supplierId: string; outsideMessageId: string; now: string }): Promise<boolean> {
  const r = await db.query(
    `UPDATE tap_token SET used_at = $5
      WHERE token_sha256 = $1 AND person_id = $2 AND subject_type = 'supplier' AND subject_id = $3 AND outside_message_id = $4
        AND used_at IS NULL AND expires_at > $5::timestamptz`,
    [t.sha256, t.personId, t.supplierId, t.outsideMessageId, t.now],
  );
  return r.rowCount === 1;
}

/** The addresses of a form's outside message: where its code goes, and the entity mailbox it leaves from. */
export async function messageAddresses(db: Db, outsideMessageId: string): Promise<{ toAddress: string | null; fromMailbox: string | null } | null> {
  const r = await db.query<{ toAddress: string | null; fromMailbox: string | null }>(
    `SELECT to_address AS "toAddress", from_mailbox AS "fromMailbox" FROM request WHERE id = $1`,
    [outsideMessageId],
  );
  return r.rows[0] ?? null;
}
