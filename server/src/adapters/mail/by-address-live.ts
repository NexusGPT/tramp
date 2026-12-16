import { z } from "zod";
import type { AddressedMail, ListByAddressInput, MailAttachment } from "../../ports/index.js";
import { ApiFailure } from "../../ports/index.js";
import { brusselsDate } from "../../ports/clock.js";
import { addressed, bare, queryValue, reachesByRoute } from "./by-address.js";
import { GMAIL_FIELDS, GMAIL_TOOL_ID, gmailAttachment, gmailAttachmentCall, gmailFoundMail, gmailHeaders, GMAIL_MAX_MESSAGES } from "./gmail.js";
import type { MailboxLink } from "./live.js";
import type { ToolCall } from "./nexus-transport.js";
import { OUTLOOK_MAX_MESSAGES, OUTLOOK_SELECT, OUTLOOK_TOOL_ID, outlookAttachments, outlookFoundMail, outlookHeaders, outlookMessageCall } from "./outlook.js";

/**
 * listByAddress on the platform's Outlook and Gmail connections: a READ-ONLY search on the recipient address (or the
 * label, or the subject word), then each kept message's attachments. [unverified] on a real mailbox: the query
 * operators (Outlook `recipients:`, Gmail `to: cc: deliveredto:`) and the extra header fields are the providers'
 * documented ones, never called from this copy (no live call is allowed). A field the answer lacks is [] or null.
 */
export interface LiveCalls {
  call(label: string, toolCall: ToolCall): Promise<unknown>;
  shapeError(label: string, value: unknown): never;
}

const Names = z.array(z.union([z.string(), z.looseObject({ emailAddress: z.looseObject({ address: z.string() }) })])).nullish();
const Extra = z.looseObject({
  to: z.union([z.string(), Names]).nullish(),
  cc: z.union([z.string(), Names]).nullish(),
  toRecipients: Names,
  ccRecipients: Names,
  labels: z.array(z.string()).nullish(),
  categories: z.array(z.string()).nullish(),
  inReplyTo: z.string().nullish(),
  authenticationResults: z.string().nullish(),
});
const addressesOf = (v: unknown): string[] => {
  if (typeof v === "string") return v.split(",").map(bare).filter((a) => a.length > 0);
  if (!Array.isArray(v)) return [];
  return v.map((x) => bare(typeof x === "string" ? x : String((x as { emailAddress?: { address?: string } }).emailAddress?.address ?? ""))).filter((a) => a.length > 0);
};
function withExtra(raw: unknown, mail: AddressedMail): AddressedMail {
  const e = Extra.safeParse(raw);
  if (!e.success) return mail;
  const x = e.data;
  return { ...mail, to: addressesOf(x.to ?? x.toRecipients), cc: addressesOf(x.cc ?? x.ccRecipients), labels: x.labels ?? x.categories ?? [], inReplyTo: x.inReplyTo ?? null, authenticationResults: x.authenticationResults ?? null };
}
const keep = (input: ListByAddressInput) => (m: AddressedMail) => reachesByRoute(m, input) && brusselsDate(new Date(m.receivedAt)) >= input.since;

export async function listOutlookByAddress(c: LiveCalls, link: MailboxLink, input: ListByAddressInput): Promise<AddressedMail[]> {
  const value = queryValue(input);
  if (input.route === "label") throw new ApiFailure("not_built", "an Outlook folder is not read by intake address yet");
  const search = input.route === "subject_tag" ? `subject:${value}` : `recipients:${value}`;
  const find: Record<string, unknown> = { search, select: `${OUTLOOK_SELECT},toRecipients,ccRecipients,categories`, maxResults: OUTLOOK_MAX_MESSAGES };
  if (link.sharedMailboxUserId !== null) find.userId = link.sharedMailboxUserId;
  const found = await c.call("listByAddress", { toolId: OUTLOOK_TOOL_ID, action: "microsoft_outlook-find-email", credentialId: link.credentialId, input: find });
  const raws = Array.isArray(found) ? found : ((found as { value?: unknown; emails?: unknown })?.value ?? (found as { emails?: unknown })?.emails);
  const headers = outlookHeaders(found) ?? c.shapeError("listByAddress", found);
  const out: AddressedMail[] = [];
  for (const [i, header] of headers.entries()) {
    const mail = withExtra((raws as unknown[])[i], addressed(outlookFoundMail(header, [])));
    if (!keep(input)(mail)) continue;
    const message = await c.call("attachments", outlookMessageCall(link, header.id));
    const files = outlookAttachments(message) ?? c.shapeError("attachments", { keys: Object.keys(Object(message)) });
    out.push({ ...mail, attachments: files });
  }
  return out;
}

export async function listGmailByAddress(c: LiveCalls, link: MailboxLink, input: ListByAddressInput): Promise<AddressedMail[]> {
  const value = queryValue(input);
  const dayBefore = new Date(Date.parse(`${input.since}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10).replaceAll("-", "/");
  const what = input.route === "label" ? `label:"${value}"` : input.route === "subject_tag" ? `subject:"${value}"` : `{to:${value} cc:${value} deliveredto:${value}}`;
  const fields = [...GMAIL_FIELDS, "to", "cc", "labels", "inReplyTo", "authenticationResults"];
  const found = await c.call("listByAddress", { toolId: GMAIL_TOOL_ID, action: "gmail-find-email", credentialId: link.credentialId, input: { q: `${what} after:${dayBefore}`, fields, maxResults: GMAIL_MAX_MESSAGES } });
  const headers = gmailHeaders(found) ?? c.shapeError("listByAddress", found);
  const out: AddressedMail[] = [];
  for (const header of headers) {
    const mail = withExtra(header, addressed(gmailFoundMail(header, [])));
    if (!keep(input)(mail)) continue;
    const files: MailAttachment[] = [];
    for (const part of header.attachments ?? []) {
      if (part.filename.length === 0) continue;
      const file = gmailAttachment(await c.call("attachment", gmailAttachmentCall(link.credentialId, header.id, part.partId)), part);
      if (file !== null) files.push(file);
    }
    out.push({ ...mail, attachments: files });
  }
  return out;
}
