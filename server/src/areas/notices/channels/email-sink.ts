import { V2 } from "@tramp/contracts";

/** One notice email the sink kept. Nothing is ever sent: there is no SMTP in this area. */
export interface SinkEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  link: string;
  unsubscribeLink: string | null;
  noticeId: string;
}

/** The sink keeps the latest messages only, so a long-running copy does not grow for ever. */
const KEEPS = 500;
const kept: SinkEmail[] = [];

/**
 * The notice email channel: it builds the fixed email (outside values escaped with V2.escapeHtml, the escaping
 * rule) and stores it in the local sink. A live sending account is a later part's: it replaces `deliverEmail`.
 */
export function deliverEmail(input: { to: string; title: string; body: string; link: string; unsubscribeLink: string | null; noticeId: string }): { providerMessageId: string } {
  const e = V2.escapeHtml;
  const html =
    `<p><strong>${e(input.title)}</strong></p><p>${e(input.body)}</p>` +
    `<p><a href="${e(input.link)}">Open in tramp</a></p>` +
    (input.unsubscribeLink ? `<p><a href="${e(input.unsubscribeLink)}">Unsubscribe</a> · Manage notices in tramp</p>` : "");
  kept.push({ to: input.to, subject: input.title, html, text: `${input.title}\n${input.body}\n${input.link}`, link: input.link, unsubscribeLink: input.unsubscribeLink, noticeId: input.noticeId });
  if (kept.length > KEEPS) kept.splice(0, kept.length - KEEPS);
  return { providerMessageId: `sink-${kept.length}-${input.noticeId}` };
}

/** Every email the sink kept, oldest first (tests and the demo read it). */
export function sinkEmails(): SinkEmail[] {
  return kept.map((m) => ({ ...m }));
}
export function clearSink(): void {
  kept.length = 0;
}
