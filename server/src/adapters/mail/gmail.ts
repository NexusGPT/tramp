import { z } from "zod";
import type { FoundMail, MailAttachment } from "../../ports/index.js";
import { brusselsDate, brusselsDateTime } from "../../ports/clock.js";
import { senderBelongsTo } from "./domain.js";
import { isRecord } from "./nexus-transport.js";
import type { ToolCall } from "./nexus-transport.js";

/**
 * Google Gmail through the platform (tool 3d49d29e-…, actions read live on 14 Dec 2026). [unverified] on a real
 * mailbox: the PRD marks Gmail unproven. `fields` names the sender, subject, date and attachment list only:
 * never `bodyText` or `snippet`. Attachment bytes come from `gmail-get-attachment-content` as base64 `data`.
 */
export const GMAIL_TOOL_ID = "3d49d29e-8c86-5c43-aa24-f4903f577e68";
const FIND = "gmail-find-email";
const CONTENT = "gmail-get-attachment-content";
const SEND = "gmail-send-email";
export const GMAIL_MAX_MESSAGES = 100;
/** The action's own ceiling for one attachment (5,000,000 bytes). */
export const GMAIL_MAX_ATTACHMENT_BYTES = 5_000_000;
export const GMAIL_FIELDS = ["sender", "subject", "date", "attachments"];

export function gmailSearchCall(credentialId: string, domain: string, since: string): ToolCall {
  // `after:` is a day boundary in the mailbox's zone; one day earlier, then the exact Brussels date filter below.
  const dayBefore = new Date(Date.parse(`${since}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10).replaceAll("-", "/");
  return {
    toolId: GMAIL_TOOL_ID,
    action: FIND,
    credentialId,
    input: { q: `from:${domain} has:attachment after:${dayBefore}`, fields: GMAIL_FIELDS, maxResults: GMAIL_MAX_MESSAGES },
  };
}

export function gmailAttachmentCall(credentialId: string, messageId: string, partId: string): ToolCall {
  return { toolId: GMAIL_TOOL_ID, action: CONTENT, credentialId, input: { messageId, partId, maxBytes: GMAIL_MAX_ATTACHMENT_BYTES } };
}

export function gmailSendCall(
  credentialId: string,
  mail: { from: string; to: string; subject: string; body: string; attachments: MailAttachment[] },
): ToolCall {
  return {
    toolId: GMAIL_TOOL_ID,
    action: SEND,
    credentialId,
    input: {
      to: [mail.to],
      subject: mail.subject,
      body: mail.body,
      bodyType: "plaintext",
      fromEmail: mail.from,
      // [unverified] a data: URI in `attachments`; the action documents paths and public URLs.
      attachments: mail.attachments.map((f) => `data:${f.contentType};base64,${Buffer.from(f.bytes).toString("base64")}`),
      attachmentFilenames: mail.attachments.map((f) => f.fileName),
    },
  };
}

const Part = z.looseObject({ partId: z.string().min(1), filename: z.string(), mimeType: z.string().nullish() });
const GmailHeader = z.looseObject({
  id: z.string().min(1),
  sender: z.string().nullish(),
  subject: z.string().nullish(),
  date: z.string().nullish(),
  attachments: z.array(Part).nullish(),
});
export type GmailHeader = z.infer<typeof GmailHeader>;

export function gmailHeaders(result: unknown): GmailHeader[] | null {
  const list = Array.isArray(result) ? result : isRecord(result) ? (result.messages ?? result.emails) : undefined;
  if (!Array.isArray(list)) return null;
  const parsed = z.array(GmailHeader).safeParse(list);
  return parsed.success ? parsed.data : null;
}

/** `"Garage Nordique <invoices@garagenordique.test>"` → `invoices@garagenordique.test`. */
export function senderAddress(sender: string): string {
  const angled = /<([^>]+)>/.exec(sender);
  return (angled?.[1] ?? sender).trim().toLowerCase();
}

export function keepGmailSupplierMail(headers: GmailHeader[], domain: string, since: string): GmailHeader[] {
  return headers.filter((h) => {
    const when = h.date ? Date.parse(h.date) : Number.NaN;
    const files = (h.attachments ?? []).filter((p) => p.filename.length > 0);
    return files.length > 0 && senderBelongsTo(senderAddress(h.sender ?? ""), domain) && !Number.isNaN(when) && brusselsDate(new Date(when)) >= since;
  });
}

const Content = z.looseObject({
  filename: z.string().nullish(),
  mimeType: z.string().nullish(),
  data: z.string().nullable(),
  tooLarge: z.boolean().nullish(),
});

/** One attachment's bytes, or null when the platform did not hand them over (too large, or no data). */
export function gmailAttachment(result: unknown, part: { filename: string; mimeType?: string | null | undefined }): MailAttachment | null {
  const parsed = Content.safeParse(result);
  if (!parsed.success || parsed.data.tooLarge === true || parsed.data.data === null) return null;
  return {
    fileName: parsed.data.filename ?? part.filename,
    contentType: parsed.data.mimeType ?? part.mimeType ?? "application/octet-stream",
    bytes: new Uint8Array(Buffer.from(parsed.data.data, "base64")),
  };
}

export function gmailFoundMail(header: GmailHeader, attachments: MailAttachment[]): FoundMail {
  return {
    messageId: header.id,
    from: senderAddress(header.sender ?? ""),
    subject: header.subject ?? "",
    receivedAt: brusselsDateTime(new Date(Date.parse(header.date ?? ""))),
    attachments,
  };
}
