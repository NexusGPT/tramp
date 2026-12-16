import type pg from "pg";

type Db = pg.Pool | pg.PoolClient;

/** One `supplier_form` row (vendors.md:307): the one-use link of a sent supplier request. Only the link's hash is kept. */
export interface FormRow {
  id: string;
  organisationId: string;
  supplierId: string;
  outsideMessageId: string;
  asks: string[];
  expiresAt: string;
  state: "sent" | "opened" | "answered" | "expired" | "replaced";
  answeredChangeId: string | null;
  entityName: string;
  /** The hash of the newest sign-in code, and its end (null when none is live). */
  codeSha256: string | null;
  codeExpiresAt: string | null;
}

export async function insertForm(db: Db, f: { id: string; organisationId: string; supplierId: string; outsideMessageId: string; asks: string[]; linkSha256: string; expiresAt: string }): Promise<void> {
  await db.query(
    `INSERT INTO supplier_form (id, organisation_id, supplier_id, outside_message_id, asks, link_token_sha256, expires_at, state)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'sent')`,
    [f.id, f.organisationId, f.supplierId, f.outsideMessageId, f.asks, f.linkSha256, f.expiresAt],
  );
}

/** A resend makes a new link: every earlier open link of the supplier is `replaced` (SUP-24). */
export async function replaceOpenForms(db: Db, organisationId: string, supplierId: string): Promise<void> {
  await db.query(`UPDATE supplier_form SET state = 'replaced' WHERE organisation_id = $1 AND supplier_id = $2 AND state IN ('sent', 'opened')`, [organisationId, supplierId]);
}

/**
 * The form of a link, by the hash of its token, with the name of the entity that sent it (the only customer fact the
 * open form shows, HR-SUP-09). Null for an unknown hash.
 */
export async function formByHash(db: Db, sha256: string, lock = false): Promise<FormRow | null> {
  const r = await db.query<FormRow>(
    `SELECT f.id, f.organisation_id AS "organisationId", f.supplier_id AS "supplierId", f.outside_message_id AS "outsideMessageId", f.asks,
            to_char(f.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "expiresAt", f.state, f.answered_change_id AS "answeredChangeId",
            e.name AS "entityName", f.code_sha256 AS "codeSha256",
            to_char(f.code_expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "codeExpiresAt"
       FROM supplier_form f JOIN request q ON q.id = f.outside_message_id JOIN entity e ON e.id = q.entity_id
      WHERE f.link_token_sha256 = $1${lock ? " FOR UPDATE OF f" : ""}`,
    [sha256],
  );
  return r.rows[0] ?? null;
}

export async function setFormState(db: Db, id: string, from: readonly FormRow["state"][], to: FormRow["state"], answeredChangeId: string | null = null): Promise<boolean> {
  const r = await db.query(
    `UPDATE supplier_form SET state = $2, answered_change_id = COALESCE($4, answered_change_id) WHERE id = $1 AND state = ANY($3::text[])`,
    [id, to, from, answeredChangeId],
  );
  return r.rowCount === 1;
}

/** Keeps the hash of the form's newest sign-in code and its end (supplier_form.code_sha256, code_expires_at); nulls drop it. */
export async function setFormCode(db: Db, id: string, codeSha256: string | null, expiresAt: string | null): Promise<void> {
  await db.query(`UPDATE supplier_form SET code_sha256 = $2, code_expires_at = $3 WHERE id = $1`, [id, codeSha256, expiresAt]);
}
