import { createHash } from "node:crypto";
import { z } from "zod";
import { requireRight } from "../../../core/access.js";
import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { parsed } from "./list-notices.js";

const SendBody = z
  .object({
    outsideMessageId: z.string().regex(/^req_[0-9a-z]{6,40}$/),
    tapToken: z.string().min(1).max(200),
    subjectLine: z.string().min(1).max(300).optional(),
    text: z.string().min(1).max(20_000).optional(),
  })
  .strict();

const Draft = z.object({
  id: z.string(), entity_id: z.string(), kind: z.string(), subject_type: z.string(), subject_id: z.string().nullable(), channel: z.string(),
  to_address: z.string().nullable(), cc_addresses: z.array(z.string()), from_connection_id: z.string().nullable(), subject_line: z.string().nullable(),
  text: z.string().nullable(), file_keys: z.array(z.string()), state: z.string(), mailbox: z.string().nullable(), connection_ok: z.boolean(),
});

/** The right a send needs: version 1's supplier request keeps `send_request`; any other kind is its own send action. */
const actionOf = (kind: string) => (kind === "supplier_document" || kind === "supplier_document_request" ? "send_request" : `send_${kind}`);
const hashOf = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");
const contentTypeOf = (key: string) => (key.toLowerCase().endsWith(".pdf") ? "application/pdf" : key.toLowerCase().endsWith(".xml") ? "application/xml" : "application/octet-stream");

/**
 * POST /v1/outside-messages (NOTE-44, rule 7.11, 5.12, 5.13): sends a reviewed draft from its entity's own mailbox,
 * only with the tap token of the person who taps. One transaction uses the token (unused, not expired, this person,
 * this draft and its subject) and marks the draft sent; the mail goes after COMMIT; a mailbox failure puts the draft
 * back and frees the token. A used, expired, forged or another person's token answers not_allowed and sends nothing.
 * Only a person in tramp taps (spec 5.13, line 566): a call made with a developer key or an AI tool's grant (a token
 * authenticator's call, `byToken`) is refused before anything is read, whatever that token's own scope allows.
 */
export async function sendOutsideMessage(ctx: UseCaseContext, body: unknown, via: { byToken: boolean }) {
  if (via.byToken) throw new ApiFailure("not_allowed", "Only your own tap in tramp sends a message outside the company: a developer key or an AI tool cannot.");
  const session = sessionOf(ctx);
  const b = parsed(SendBody, body, "body");
  const db = dbOf(ctx);
  const found = await db.pool.query(
    `SELECT r.id, r.entity_id, r.kind, r.subject_type, r.subject_id, r.channel, r.to_address, r.cc_addresses, r.from_connection_id, r.subject_line,
            r.text, r.file_keys, r.state, e.mailbox,
            (r.from_connection_id IS NULL OR EXISTS (SELECT 1 FROM connection c WHERE c.id = r.from_connection_id AND c.entity_id = r.entity_id AND c.kind = 'mailbox')) AS connection_ok
       FROM request r JOIN entity e ON e.id = r.entity_id
      WHERE r.id = $1 AND r.entity_id = ANY($2::text[]) AND e.organisation_id = $3`,
    [b.outsideMessageId, session.entityIds, session.organisationId],
  );
  if (found.rowCount !== 1) throw notFound();
  const draft = Draft.parse(found.rows[0]);
  const status = (await db.pool.query<{ status: "invited" | "active" | "removed" }>(`SELECT status FROM person WHERE id = $1`, [session.personId])).rows[0]?.status ?? "removed";
  requireRight(session, status, actionOf(draft.kind));
  if (draft.channel !== "email") throw new ApiFailure("not_built", `sending by ${draft.channel} is not built yet (receivables.md INV-39)`);
  if (draft.to_address === null) throw new ApiFailure("conflict", "This draft has no address to send to.");
  if (draft.mailbox === null || !draft.connection_ok) throw new ApiFailure("upstream_down", "this entity has no mailbox of its own to send from");
  const from = draft.mailbox;
  const now = ctx.ports.clock.now();
  const tokenHash = hashOf(b.tapToken);
  const attachments = await Promise.all(
    draft.file_keys.map(async (key) => ({ fileName: key.slice(key.lastIndexOf("/") + 1), contentType: contentTypeOf(key), bytes: await ctx.ports.files.get(key) })),
  );

  const sent = await withTransaction(db, async (c) => {
    const used = await c.query(
      `UPDATE tap_token SET used_at = $5 WHERE token_sha256 = $1 AND person_id = $2 AND outside_message_id = $3 AND subject_type = $4
          AND subject_id IS NOT DISTINCT FROM $6 AND used_at IS NULL AND expires_at > $5::timestamptz`,
      [tokenHash, session.personId, draft.id, draft.subject_type, now, draft.subject_id],
    );
    if (used.rowCount !== 1) throw new ApiFailure("not_allowed", "this send needs your own tap on a fresh draft: open the message again");
    const row = await c.query<{ subject_line: string; text: string; to_address: string }>(
      `UPDATE request SET state = 'sent', sent_by = $2, sent_at = $3, from_mailbox = $4, subject_line = coalesce($5, subject_line), text = coalesce($6, text),
              subject = coalesce($5, subject_line), body = coalesce($6, text)
        WHERE id = $1 AND state = 'draft'
        RETURNING subject_line, text, to_address`,
      [draft.id, session.personId, now, from, b.subjectLine ?? null, b.text ?? null],
    );
    if (row.rowCount !== 1) throw new ApiFailure("conflict", "This message was already sent.");
    return row.rows[0] as { subject_line: string; text: string; to_address: string };
  });

  let providerMessageId: string | null = null;
  try {
    for (const to of [sent.to_address, ...draft.cc_addresses]) {
      const r = await ctx.ports.mail.send({ from, to, subject: sent.subject_line, body: sent.text, attachments });
      if (to === sent.to_address) providerMessageId = r.messageId;
    }
  } catch (err) {
    await withTransaction(db, async (c) => {
      await c.query(`UPDATE request SET state = 'draft', sent_by = NULL, sent_at = NULL WHERE id = $1 AND entity_id = $2`, [draft.id, draft.entity_id]);
      await c.query(`UPDATE tap_token SET used_at = NULL WHERE token_sha256 = $1 AND person_id = $2`, [tokenHash, session.personId]);
    });
    throw new ApiFailure("upstream_down", `the mailbox did not send the message: ${err instanceof Error ? err.message : String(err)}`);
  }
  await db.pool.query(`UPDATE request SET provider_message_id = $2 WHERE id = $1`, [draft.id, providerMessageId]);
  return {
    id: draft.id, entityId: draft.entity_id, kind: draft.kind, subjectType: draft.subject_type, subjectId: draft.subject_id, channel: draft.channel,
    toAddress: sent.to_address, ccAddresses: draft.cc_addresses, fromMailbox: from, subjectLine: sent.subject_line, text: sent.text,
    fileKeys: draft.file_keys, state: "sent", sentBy: session.personId, sentAt: now, providerMessageId,
  };
}
