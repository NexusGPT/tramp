import { z } from "zod";
import type { FoundMail, MailAttachment } from "../../ports/index.js";
import { brusselsDate, brusselsDateTime } from "../../ports/clock.js";
import { senderBelongsTo } from "./domain.js";
import { isRecord } from "./nexus-transport.js";
import type { ToolCall } from "./nexus-transport.js";

/**
 * Microsoft Outlook through the platform (tool 0a67475b-…, actions read live on 14 Dec 2026).
 * Search: `search: "from:<domain>"` reads the sender and the subject only (`select` names no body field).
 * Attachments: `get-message` with `includeAttachments: true` carries each file as base64 `contentBytes`;
 * its answer also holds the body, which this file never reads: only `attachments` is parsed.
 */
export const OUTLOOK_TOOL_ID = "0a67475b-3ff5-5d03-99d0-7c0b5a242e09";
const FIND = "microsoft_outlook-find-email";
const GET = "microsoft_outlook-get-message";
const SEND = "microsoft_outlook-send-email";
/** The connector's own default page; no page token exists on this action. */
export const OUTLOOK_MAX_MESSAGES = 100;
/** Sender, subject, date, attachment flag: never `body` or `bodyPreview`. */
export const OUTLOOK_SELECT = "id,receivedDateTime,hasAttachments,subject,from";

export interface OutlookLink {
  credentialId: string;
  sharedMailboxUserId: string | null;
}

export function outlookSearchCall(link: OutlookLink, domain: string): ToolCall {
  const input: Record<string, unknown> = { search: `from:${domain}`, select: OUTLOOK_SELECT, maxResults: OUTLOOK_MAX_MESSAGES };
  if (link.sharedMailboxUserId !== null) input.userId = link.sharedMailboxUserId;
  return { toolId: OUTLOOK_TOOL_ID, action: FIND, credentialId: link.credentialId, input };
}

export function outlookMessageCall(link: OutlookLink, messageId: string): ToolCall {
  const input: Record<string, unknown> = { messageId, includeAttachments: true };
  if (link.sharedMailboxUserId !== null) input.userId = link.sharedMailboxUserId;
  return { toolId: OUTLOOK_TOOL_ID, action: GET, credentialId: link.credentialId, input };
}

export function outlookSendCall(
  link: OutlookLink,
  mail: { to: string; subject: string; body: string; attachments: MailAttachment[] },
): ToolCall {
  const input: Record<string, unknown> = {
    recipients: [mail.to],
    subject: mail.subject,
    content: mail.body,
    contentType: "text",
    isDraft: false,
    // [unverified] a data: URI in `files`; the action documents file URLs and /tmp paths.
    files: mail.attachments.map(dataUri),
  };
  if (link.sharedMailboxUserId !== null) input.userId = link.sharedMailboxUserId;
  return { toolId: OUTLOOK_TOOL_ID, action: SEND, credentialId: link.credentialId, input };
}

function dataUri(file: MailAttachment): string {
  return `data:${file.contentType};name=${encodeURIComponent(file.fileName)};base64,${Buffer.from(file.bytes).toString("base64")}`;
}

const Address = z.looseObject({ emailAddress: z.looseObject({ address: z.string(), name: z.string().nullish() }) });
const FoundEmail = z.looseObject({
  id: z.string().min(1),
  receivedDateTime: z.iso.datetime({ offset: true }),
  hasAttachments: z.boolean().nullish(),
  subject: z.string().nullish(),
  from: Address.nullish(),
});
export type OutlookHeader = z.infer<typeof FoundEmail>;

/** The find-email `result` comes in three shapes (a bare list, `{ value }`, `{ count, emails }`); `count` lies. */
export function outlookHeaders(result: unknown): OutlookHeader[] | null {
  const list = Array.isArray(result) ? result : pick(result, "value") ?? pick(result, "emails");
  if (!Array.isArray(list)) return null;
  const parsed = z.array(FoundEmail).safeParse(list);
  return parsed.success ? parsed.data : null;
}

function pick(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

/** Keeps the messages of the supplier domain, received on or after `since` (Brussels), with an attachment. */
export function keepSupplierMail(headers: OutlookHeader[], domain: string, since: string): OutlookHeader[] {
  return headers.filter((h) => {
    const sender = h.from?.emailAddress.address ?? "";
    return h.hasAttachments !== false && senderBelongsTo(sender, domain) && brusselsDate(new Date(h.receivedDateTime)) >= since;
  });
}

const FileAttachment = z.looseObject({
  "@odata.type": z.string().nullish(),
  name: z.string().min(1),
  contentType: z.string().nullish(),
  isInline: z.boolean().nullish(),
  contentBytes: z.string().nullish(),
});
const MessageAttachments = z.looseObject({ attachments: z.array(z.looseObject({})).nullish() });

/** File attachments only: inline images (signatures, logos) and attached e-mails are not documents. */
export function outlookAttachments(result: unknown): MailAttachment[] | null {
  const message = MessageAttachments.safeParse(result);
  if (!message.success) return null;
  const files: MailAttachment[] = [];
  for (const raw of message.data.attachments ?? []) {
    const file = FileAttachment.safeParse(raw);
    if (!file.success) continue;
    const a = file.data;
    if (a["@odata.type"] !== "#microsoft.graph.fileAttachment" || a.isInline === true || !a.contentBytes) continue;
    files.push({ fileName: a.name, contentType: a.contentType ?? "application/octet-stream", bytes: new Uint8Array(Buffer.from(a.contentBytes, "base64")) });
  }
  return files;
}

export function outlookFoundMail(header: OutlookHeader, attachments: MailAttachment[]): FoundMail {
  return {
    messageId: header.id,
    from: header.from?.emailAddress.address.trim().toLowerCase() ?? "",
    subject: header.subject ?? "",
    receivedAt: brusselsDateTime(new Date(header.receivedDateTime)),
    attachments,
  };
}
