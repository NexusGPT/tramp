import type { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import type { MailStatusQuery } from "../bodies.js";
import { intakeSql } from "../store.js";

const NONE = { kind: "none" as const, id: null, state: null, url: null };

/**
 * GET /v1/extension/mail-status?from=&subject=&date= (X5, EXT-02): what tramp made of one email the person opens in
 * Gmail or Outlook on the web, found through this area's log (`intake_mail`: sender, subject, day received), else
 * through the mail fields a bill or document carries (0004: mail_from, mail_subject, mail_received_at).
 * Only what the session may see is answered: a bill or document of another entity answers `none`, like an email
 * tramp never saw (H11), so the bar can never reveal it.
 */
export async function getMailStatus(ctx: UseCaseContext, query: z.infer<typeof MailStatusQuery>) {
  const session = sessionOf(ctx);
  const sql = intakeSql(dbOf(ctx).pool);
  const from = query.from.trim().toLowerCase();
  const mails = await sql<{ bill_ids: string[]; made_ids: string[] }>(
    `SELECT bill_ids, made_ids FROM intake_mail
      WHERE organisation_id = $1 AND (lower(sender) = $2 OR lower(sender) LIKE '%<' || $2 || '>%') AND subject = $3
        AND (received_at AT TIME ZONE 'Europe/Brussels')::date = $4::date
      ORDER BY received_at DESC, id`,
    [session.organisationId, from, query.subject, query.date],
  );
  const billIds = mails.flatMap((m) => m.bill_ids);
  if (billIds.length > 0) {
    const bill = (await sql<{ id: string; stage: string }>(`SELECT id, stage FROM bill WHERE id = ANY($1::text[]) AND entity_id = ANY($2::text[]) ORDER BY created_at, id LIMIT 1`, [billIds, session.entityIds]))[0];
    if (bill !== undefined) return { kind: "bill" as const, id: bill.id, state: bill.stage, url: `/bills/${bill.id}` };
  }
  const madeIds = mails.flatMap((m) => m.made_ids).filter((id) => id.startsWith("doc_"));
  if (madeIds.length > 0) {
    const doc = (await sql<{ id: string }>(`SELECT id FROM document WHERE id = ANY($1::text[]) AND entity_id = ANY($2::text[]) ORDER BY created_at, id LIMIT 1`, [madeIds, session.entityIds]))[0];
    if (doc !== undefined) return { kind: "document" as const, id: doc.id, state: "read", url: `/documents/${doc.id}` };
  }
  // A bill or document another path made from a mailbox carries the email's own fields (0004): the same lookup there.
  const sameMail = `(lower(mail_from) = $2 OR lower(mail_from) LIKE '%<' || $2 || '>%') AND mail_subject = $3 AND (mail_received_at AT TIME ZONE 'Europe/Brussels')::date = $4::date`;
  const bill = (await sql<{ id: string; stage: string }>(`SELECT id, stage FROM bill WHERE entity_id = ANY($1::text[]) AND ${sameMail} ORDER BY created_at, id LIMIT 1`, [session.entityIds, from, query.subject, query.date]))[0];
  if (bill !== undefined) return { kind: "bill" as const, id: bill.id, state: bill.stage, url: `/bills/${bill.id}` };
  const doc = (await sql<{ id: string }>(`SELECT id FROM document WHERE entity_id = ANY($1::text[]) AND ${sameMail} ORDER BY created_at, id LIMIT 1`, [session.entityIds, from, query.subject, query.date]))[0];
  if (doc !== undefined) return { kind: "document" as const, id: doc.id, state: "read", url: `/documents/${doc.id}` };
  return NONE;
}
