import { BUILT_PORT_SOURCE, useBuiltMailPort } from "../adapters/mail/by-address.js";
import { createMailPort } from "../adapters/mail/index.js";
import { intakeMailSource, setIntakeMailSource } from "../areas/intake/mail-source.js";
import type { MailPort } from "./connectors.js";
import type { ServerEnv } from "./env.js";
import type { PlatformLink } from "./platform-link.js";

/**
 * The mail port of buildPorts, and CS-2's one wiring: the intake area's mailbox job reads mail by address through
 * this port (listByAddress) unless a test or demo set its own source. Only Outlook and Gmail links read mail.
 */
export function buildMailPort(env: ServerEnv, mailboxLink: (mailbox: string) => Promise<PlatformLink | null>): MailPort {
  const mail = createMailPort(env, {
    directory: {
      execute: async (mailbox) => {
        const link = await mailboxLink(mailbox);
        if (link === null || (link.provider !== "outlook" && link.provider !== "gmail")) return null;
        return { provider: link.provider, credentialId: link.credentialId, sharedMailboxUserId: link.sharedMailboxUserId };
      },
    },
  });
  useBuiltMailPort(mail);
  if (intakeMailSource().describe().state === "missing") setIntakeMailSource(BUILT_PORT_SOURCE);
  return mail;
}
