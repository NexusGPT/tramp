import type { Route } from "../constants.js";

/** One email of a connected mailbox, as the intake source reads it (the fields extension.md section 6 adds to FoundMail). */
export interface IntakeMessage {
  messageId: string;
  from: string;
  to: readonly string[];
  cc: readonly string[];
  subject: string;
  receivedAt: string;
  inReplyTo: string | null;
  /** The mailbox's labels or folder names (Gmail labels, Outlook folders). */
  labels: readonly string[];
  /** The mailbox's own `Authentication-Results` header, or null when the source does not give it. */
  authenticationResults: string | null;
  attachments: ReadonlyArray<{ fileName: string; contentType: string; bytes: Uint8Array }>;
}

/** The address part of `Name <a@b.c>` or `a@b.c`, lower case and trimmed. */
export function bareAddress(value: string): string {
  const inBrackets = /<([^<>]+)>/.exec(value);
  return (inBrackets?.[1] ?? value).trim().toLowerCase();
}

/** The local part before `+`, and the tag after it: `aurore+factures@x-mail.test` gives `aurore@x-mail.test` and `factures`. */
export function plusParts(address: string): { base: string; tag: string | null } {
  const at = address.lastIndexOf("@");
  if (at < 0) return { base: address, tag: null };
  const local = address.slice(0, at);
  const plus = local.indexOf("+");
  if (plus < 0) return { base: address, tag: null };
  return { base: `${local.slice(0, plus)}${address.slice(at)}`, tag: local.slice(plus + 1) };
}

/** The plus address W1 proposes for a purpose on a mailbox: `aurore@x-mail.test` + `factures` = `aurore+factures@x-mail.test`. */
export function proposePlusAddress(mailbox: string, word: string): string {
  const at = mailbox.lastIndexOf("@");
  return `${mailbox.slice(0, at)}+${word}${mailbox.slice(at)}`.toLowerCase();
}

/**
 * Whether one email reached one intake address (extension.md section 7, the five ways). The source already narrows
 * its search; this check runs again on every email before anything is made, so a wide answer of a mailbox never
 * hands a stranger's mail to a purpose.
 */
export function reachesAddress(message: IntakeMessage, address: { address: string; route: Route; routeValue: string | null }): boolean {
  const wanted = address.address.trim().toLowerCase();
  const recipients = [...message.to, ...message.cc].map(bareAddress);
  switch (address.route) {
    case "alias":
    case "plus_address":
    case "shared_mailbox":
      return recipients.includes(wanted);
    case "label": {
      const label = (address.routeValue ?? "").trim().toLowerCase();
      return label.length > 0 && message.labels.some((l) => l.trim().toLowerCase() === label);
    }
    case "subject_tag": {
      const tag = (address.routeValue ?? "").trim().toLowerCase();
      return tag.length > 0 && message.subject.toLowerCase().includes(tag);
    }
  }
}

/** A route whose value names the label or the tag must carry one; the address routes carry none. */
export function routeValueProblem(route: Route, routeValue: string | null): string | null {
  const needs = route === "label" || route === "subject_tag";
  if (needs && (routeValue === null || routeValue.trim().length === 0)) return `the route ${route} needs its ${route === "label" ? "label name" : "tag word"}`;
  return null;
}
