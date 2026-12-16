import type { FoundMail, MailAttachment, MailPort, ServerEnv } from "../../ports/index.js";
import { ApiFailure } from "../../ports/index.js";
import { supplierDomain } from "./domain.js";
import { gmailAttachment, gmailAttachmentCall, gmailFoundMail, gmailHeaders, gmailSearchCall, gmailSendCall, keepGmailSupplierMail } from "./gmail.js";
import type { ToolCall, ToolTransport } from "./nexus-transport.js";
import { listGmailByAddress, listOutlookByAddress } from "./by-address-live.js";
import { keepSupplierMail, outlookAttachments, outlookFoundMail, outlookHeaders, outlookMessageCall, outlookSearchCall, outlookSendCall } from "./outlook.js";
import { checkAddresses } from "./sink.js";

/** Which platform connection serves one centre mailbox. Always named: the adapter never falls back to a default. */
export interface MailboxLink {
  provider: "outlook" | "gmail";
  credentialId: string;
  /** Outlook shared mailbox: its owner's UPN or id; null for the connected person's own mailbox. */
  sharedMailboxUserId: string | null;
}

/** Port: the link of a centre mailbox, or null when that mailbox has no connection. */
export interface MailboxDirectory {
  execute(mailbox: string): Promise<MailboxLink | null>;
}

export type MailLog = (line: string) => void;

/**
 * The LIVE adapter: the platform's Outlook and Gmail connections. It refuses to start unless
 * TRAMP_MAIL_LIVE is exactly 'yes', which no build, test or demo sets (docs/DIGEST.md trap 1).
 */
export function createLiveMailPort(
  env: Pick<ServerEnv, "TRAMP_MAIL_LIVE">,
  deps: { transport: ToolTransport; directory: MailboxDirectory; log: MailLog },
): MailPort {
  if (env.TRAMP_MAIL_LIVE !== "yes") {
    throw new Error("live mail adapter refused to start: TRAMP_MAIL_LIVE is not 'yes'");
  }
  const { transport, directory, log } = deps;

  async function call(label: string, toolCall: ToolCall): Promise<unknown> {
    const answer = await transport.execute(toolCall);
    if (!answer.ok) {
      log(`mail: ${label} (${toolCall.action}) failed: status ${answer.error.status ?? "none"} body ${answer.error.body}`);
      throw new ApiFailure("upstream_down", "the mailbox is not answering");
    }
    return answer.value;
  }

  async function linkOf(mailbox: string): Promise<MailboxLink> {
    const link = await directory.execute(mailbox.toLowerCase());
    if (link === null || link.credentialId.length === 0) {
      log(`mail: no connection for mailbox ${mailbox}`);
      throw new ApiFailure("upstream_down", "this mailbox is not connected");
    }
    return link;
  }

  function shapeError(label: string, value: unknown): never {
    log(`mail: ${label} answered an unknown shape: ${JSON.stringify(value).slice(0, 2000)}`);
    throw new ApiFailure("upstream_down", "the mailbox answered in an unknown way");
  }

  async function searchOutlook(link: MailboxLink, domain: string, since: string): Promise<FoundMail[]> {
    const found = await call("search", outlookSearchCall(link, domain));
    const headers = outlookHeaders(found) ?? shapeError("search", found);
    const mails: FoundMail[] = [];
    for (const header of keepSupplierMail(headers, domain, since)) {
      const message = await call("attachments", outlookMessageCall(link, header.id));
      const files = outlookAttachments(message) ?? shapeError("attachments", { keys: Object.keys(Object(message)) });
      if (files.length > 0) mails.push(outlookFoundMail(header, files));
    }
    return mails;
  }

  async function searchGmail(link: MailboxLink, domain: string, since: string): Promise<FoundMail[]> {
    const found = await call("search", gmailSearchCall(link.credentialId, domain, since));
    const headers = gmailHeaders(found) ?? shapeError("search", found);
    const mails: FoundMail[] = [];
    for (const header of keepGmailSupplierMail(headers, domain, since)) {
      const files: MailAttachment[] = [];
      for (const part of header.attachments ?? []) {
        if (part.filename.length === 0) continue;
        const content = await call("attachment", gmailAttachmentCall(link.credentialId, header.id, part.partId));
        const file = gmailAttachment(content, part);
        if (file === null) log(`mail: attachment ${part.filename} of ${header.id} not handed over (too large or empty)`);
        else files.push(file);
      }
      if (files.length > 0) mails.push(gmailFoundMail(header, files));
    }
    return mails;
  }

  return {
    describe: () => ({ state: "live", note: "supplier mail through the platform's Outlook and Gmail connections" }),
    async searchBySupplierDomain({ mailbox, domain, since }) {
      const wanted = supplierDomain(domain);
      const link = await linkOf(mailbox);
      return link.provider === "outlook" ? searchOutlook(link, wanted, since) : searchGmail(link, wanted, since);
    },
    async listByAddress(input) {
      const link = await linkOf(input.mailbox);
      return (link.provider === "outlook" ? listOutlookByAddress : listGmailByAddress)({ call, shapeError }, link, input);
    },
    async send(input) {
      const cc = input.cc ?? [];
      checkAddresses(input.from, input.to, cc);
      const link = await linkOf(input.from);
      const toolCall = link.provider === "outlook" ? outlookSendCall(link, input) : gmailSendCall(link.credentialId, input);
      // [unverified] the actions' copy fields: Outlook `ccRecipients`, Gmail `cc` (one message, never one per address)
      if (cc.length > 0) toolCall.input[link.provider === "outlook" ? "ccRecipients" : "cc"] = cc;
      const answer = await call("send", toolCall);
      const id = typeof answer === "object" && answer !== null && "id" in answer && typeof answer.id === "string" ? answer.id : null;
      return { messageId: id ?? `${link.provider}_${Date.now().toString(36)}` };
    },
    sent: async () => [],
  };
}
