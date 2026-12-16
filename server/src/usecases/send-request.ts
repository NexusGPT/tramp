import { NoDocumentReason, OpenItem, OpenItemState } from "@tramp/contracts";
import type { RequestsApi } from "@tramp/contracts";
import { z } from "zod";
import { documentFileKey } from "../adapters/files/index.js";
import { dbOf, newId, notFound, sessionOf, withTransaction } from "../core/index.js";
import { ApiFailure, brusselsDateTime } from "../ports/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";
import { EXPECTED_FILE_NAME, expectedSheet, hashTapToken, loadRequestFacts, mailboxOf } from "./draft-request.js";

const OPEN_ITEM_COLUMNS = `id, entity_id, movement_id, state, opened_on::text AS opened_on, asked_date::text AS asked_date, reminders_sent,
  last_reminded_on::text AS last_reminded_on, handed_over_on::text AS handed_over_on, reason_code, reason_note, reason_set_by, reason_set_at,
  reason_decision, reason_decided_by, reason_decided_at, closed_at, closed_by`;
const day = z.string().nullable();
const instant = z.date().nullable();
const OpenItemRow = z.object({
  id: z.string(), entity_id: z.string(), movement_id: z.string(), state: OpenItemState, opened_on: z.string(), asked_date: day,
  reminders_sent: z.number().int(), last_reminded_on: day, handed_over_on: day, reason_code: NoDocumentReason.nullable(),
  reason_note: z.string().nullable(), reason_set_by: z.string().nullable(), reason_set_at: instant, reason_decision: z.enum(["approved", "rejected"]).nullable(),
  reason_decided_by: z.string().nullable(), reason_decided_at: instant, closed_at: instant, closed_by: z.enum(["match", "reason"]).nullable(),
});
const iso = (d: Date | null): string | null => (d === null ? null : brusselsDateTime(d));

/** An open_item row as the contract's OpenItem (timestamps written in Europe/Brussels). */
function openItemOf(row: unknown): OpenItem {
  const r = OpenItemRow.parse(row);
  const reason =
    r.reason_code === null || r.reason_set_at === null
      ? null
      : { code: r.reason_code, note: r.reason_note, setBy: r.reason_set_by, setAt: brusselsDateTime(r.reason_set_at), decision: r.reason_decision, decidedBy: r.reason_decided_by, decidedAt: iso(r.reason_decided_at) };
  return OpenItem.parse({
    id: r.id, entityId: r.entity_id, movementId: r.movement_id, state: r.state, openedOn: r.opened_on, askedDate: r.asked_date, remindersSent: r.reminders_sent,
    lastRemindedOn: r.last_reminded_on, handedOverOn: r.handed_over_on, reason, closedAt: iso(r.closed_at), closedBy: r.closed_by,
  });
}

/**
 * POST /v1/requests: Send the reviewed email from the entity's mailbox. Refused without the draft's tap token.
 * Order (ledger before effect): ONE transaction uses the token (atomically: unused, not expired, same person and
 * payment), writes the request and the asked date; only after COMMIT does the email go to the mail port. A port
 * failure undoes the request row and the asked date and frees the token, so the next tap is the only retry.
 */
export async function sendRequest(ctx: UseCaseContext, input: RouteInput<undefined, undefined, z.infer<typeof RequestsApi.SendRequestBody>>): Promise<z.infer<typeof RequestsApi.SendRequestResponse>> {
  const session = sessionOf(ctx);
  const b = input.body;
  const f = await loadRequestFacts(ctx, session, b.movementId);
  const from = mailboxOf(f);
  const sheet = await expectedSheet(ctx, f);
  const now = ctx.ports.clock.now();
  const requestId = newId("request");
  const key = documentFileKey(f.entity_id, requestId, EXPECTED_FILE_NAME);
  const tokenHash = hashTapToken(b.tapToken);
  const db = dbOf(ctx);

  const { askedBefore, openItem } = await withTransaction(db, async (c) => {
    const used = await c.query(
      `UPDATE tap_token SET used_at = $4 WHERE token_sha256 = $1 AND person_id = $2 AND movement_id = $3 AND used_at IS NULL AND expires_at > $4::timestamptz`,
      [tokenHash, session.personId, f.movement_id, now],
    );
    if (used.rowCount !== 1) throw new ApiFailure("not_allowed", "this send needs the one-time code of a fresh draft: open the email again");
    const locked = await c.query(`SELECT state, asked_date::text AS asked_date FROM open_item WHERE id = $1 AND entity_id = ANY($2::text[]) FOR UPDATE`, [
      f.open_item_id,
      session.entityIds,
    ]);
    if (locked.rowCount !== 1) throw notFound();
    const prior = z.object({ state: OpenItemState, asked_date: day }).parse(locked.rows[0]);
    if (prior.state === "closed") throw new ApiFailure("conflict", "this payment got its document in the meantime");
    await ctx.ports.files.put({ key, bytes: sheet.bytes, contentType: "application/pdf" });
    await c.query(
      `INSERT INTO request (id, entity_id, open_item_id, supplier_email, from_mailbox, subject, body, attachment_file_key, sent_by, sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [requestId, f.entity_id, f.open_item_id, b.to, from, b.subject, b.body, key, session.personId, now],
    );
    const updated = await c.query(`UPDATE open_item SET asked_date = $1 WHERE id = $2 AND entity_id = ANY($3::text[]) RETURNING ${OPEN_ITEM_COLUMNS}`, [
      ctx.ports.clock.today(),
      f.open_item_id,
      session.entityIds,
    ]);
    return { askedBefore: prior.asked_date, openItem: openItemOf(updated.rows[0]) };
  });

  try {
    await ctx.ports.mail.send({ from, to: b.to, subject: b.subject, body: b.body, attachments: [{ fileName: EXPECTED_FILE_NAME, contentType: "application/pdf", bytes: sheet.bytes }] });
  } catch (err) {
    await withTransaction(db, async (c) => {
      await c.query(`DELETE FROM request WHERE id = $1 AND entity_id = ANY($2::text[])`, [requestId, session.entityIds]);
      await c.query(`UPDATE open_item SET asked_date = $1 WHERE id = $2 AND entity_id = ANY($3::text[])`, [askedBefore, f.open_item_id, session.entityIds]);
      await c.query(`UPDATE tap_token SET used_at = NULL WHERE token_sha256 = $1 AND person_id = $2`, [tokenHash, session.personId]);
    });
    if (err instanceof ApiFailure) throw err;
    throw new ApiFailure("upstream_down", `the mailbox did not send the email: ${err instanceof Error ? err.message : String(err)}`);
  }

  return {
    request: { id: requestId, openItemId: f.open_item_id, supplierEmail: b.to, fromMailbox: from, subject: b.subject, body: b.body, attachmentFileKey: key, sentBy: session.personId, sentAt: now },
    openItem,
  };
}
