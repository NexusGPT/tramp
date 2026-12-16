import { Email } from "@tramp/contracts";
import type { AddressedMail, Clock, FoundMail, MailAttachment, MailPort } from "../../ports/index.js";
import { ApiFailure } from "../../ports/index.js";
import { brusselsDate } from "../../ports/clock.js";
import { ADDRESS_ROUTES, addressed, mailboxOf, reachesByRoute } from "./by-address.js";
import { senderBelongsTo, supplierDomain } from "./domain.js";

/** One message the sink kept instead of sending. */
export interface SinkMessage {
  messageId: string;
  from: string;
  to: string;
  cc: string[];
  subject: string;
  body: string;
  attachments: MailAttachment[];
  at: string;
}

/** One inbound mail a test hands to an intake address (tests/high-risk kit.deliverToIntake). */
export interface TestDelivery {
  to: string;
  from: string;
  subject: string;
  attachment?: MailAttachment;
  cc?: string[];
  labels?: string[];
  /** The receiving mailbox's own sender check; default: SPF and DMARC passed. */
  authenticationResults?: string | null;
  /** The connected mailbox it lands in; default: the `to` address without its plus tag. */
  mailbox?: string;
}

/**
 * The DEFAULT mail adapter: it stores each message and sends nothing. It opens no connection and calls no
 * network, so no build, test or demo can reach a supplier. Its mailbox holds only what `deliver` or
 * `deliverForTest` puts in it (empty by default), so a search never reads a real mailbox either.
 */
export interface MailSink extends MailPort {
  /** Puts a mail into a sink mailbox, for tests and demos. */
  deliver(mailbox: string, mail: FoundMail): void;
  /** Puts one inbound mail where its address leads, received now on the service clock (tests only). */
  deliverForTest(mail: TestDelivery): Promise<void>;
  /** Every stored message, with its body and attachments. */
  messages(): SinkMessage[];
}

export function createMailSink(clock: Clock): MailSink {
  const outbox: SinkMessage[] = [];
  const inbox = new Map<string, FoundMail[]>();
  const deliver = (mailbox: string, mail: FoundMail): void => {
    const key = mailbox.toLowerCase();
    inbox.set(key, [...(inbox.get(key) ?? []), mail]);
  };
  const testMail: AddressedMail[] = [];
  let delivered = 0;
  return {
    describe: () => ({ state: "sink", note: "stores supplier mail and sends nothing; searches only mail put into it" }),
    async searchBySupplierDomain({ mailbox, domain, since }) {
      const wanted = supplierDomain(domain);
      return (inbox.get(mailbox.toLowerCase()) ?? []).filter(
        (m) => senderBelongsTo(m.from, wanted) && brusselsDate(new Date(m.receivedAt)) >= since,
      );
    },
    async listByAddress(input) {
      // an alias reaches its mailbox by definition: a test mail to an address is found from any mailbox listing it
      const own = inbox.get(input.mailbox.toLowerCase()) ?? [];
      const tests = ADDRESS_ROUTES.includes(input.route) ? testMail.filter((m) => !own.includes(m)) : [];
      return [...own, ...tests]
        .map(addressed)
        .filter((m) => reachesByRoute(m, input) && brusselsDate(new Date(m.receivedAt)) >= input.since);
    },
    async send(input) {
      checkAddresses(input.from, input.to, input.cc ?? []);
      if (input.subject.trim().length === 0) throw new ApiFailure("invalid", "the email needs a subject", { fields: [{ path: "subject", problem: "empty" }] });
      const message: SinkMessage = { messageId: `sink_${outbox.length + 1}`, ...input, cc: [...(input.cc ?? [])], attachments: [...input.attachments], at: clock.now() };
      outbox.push(message);
      return { messageId: message.messageId };
    },
    async sent() {
      return outbox.map(({ from, to, cc, subject, at }) => ({ from, to, ...(cc.length > 0 ? { cc: [...cc] } : {}), subject, at }));
    },
    deliver,
    async deliverForTest(mail) {
      delivered += 1;
      const one: AddressedMail = {
        messageId: `sink_in_${delivered}`,
        from: mail.from,
        subject: mail.subject,
        receivedAt: clock.now(),
        attachments: mail.attachment === undefined ? [] : [mail.attachment],
        to: [mail.to],
        cc: [...(mail.cc ?? [])],
        labels: [...(mail.labels ?? [])],
        inReplyTo: null,
        authenticationResults: mail.authenticationResults === undefined ? "sink; spf=pass; dmarc=pass" : mail.authenticationResults,
      };
      testMail.push(one);
      deliver(mail.mailbox ?? mailboxOf(mail.to), one);
    },
    messages: () => outbox.map((m) => ({ ...m, cc: [...m.cc], attachments: [...m.attachments] })),
  };
}

export function checkAddresses(from: string, to: string, cc: readonly string[] = []): void {
  const fields = [
    ...(Email.safeParse(from).success ? [] : [{ path: "from", problem: "not an email address" }]),
    ...(Email.safeParse(to).success ? [] : [{ path: "to", problem: "not an email address" }]),
    ...cc.flatMap((a, i) => (Email.safeParse(a).success ? [] : [{ path: `cc.${i}`, problem: "not an email address" }])),
  ];
  if (fields.length > 0) throw new ApiFailure("invalid", "an email address is not valid", { fields });
}
