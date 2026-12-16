import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";

/**
 * GET /v1/read-failures (EXP-08 "Could not read"): the receipts that came in and could not be used: refused or unread
 * mails of the intake log (extension.md `intake_mail`) and stored documents whose reading gave nothing.
 */
export async function listReadFailures(ctx: UseCaseContext): Promise<{ items: unknown[] }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const docs = await db.query(
    `SELECT d.id, 'document' AS kind, d.file_name AS "fileName", d.source, to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
     FROM document d WHERE d.entity_id = ANY($1::text[]) AND d.source <> 'declaration'
       AND (d.read IS NULL OR (d.read->'total' = 'null'::jsonb AND d.read->'date' = 'null'::jsonb))
     ORDER BY d.created_at DESC, d.id LIMIT 200`,
    [session.entityIds],
  );
  const mails = await db.query(
    `SELECT id, 'mail' AS kind, sender, subject, outcome, reason, to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
     FROM intake_mail WHERE organisation_id = $1 AND (entity_id IS NULL OR entity_id = ANY($2::text[]))
       AND outcome IN ('unreadable', 'refused_unknown_sender', 'refused_not_authenticated', 'no_attachment')
     ORDER BY received_at DESC, id LIMIT 200`,
    [session.organisationId, session.entityIds],
  );
  return { items: [...docs.rows, ...mails.rows] };
}
