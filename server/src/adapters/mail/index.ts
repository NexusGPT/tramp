import type { MailPort, ServerEnv } from "../../ports/index.js";
import { ApiFailure, hasNexus } from "../../ports/index.js";
import { makeClock } from "../../ports/clock.js";
import { createLiveMailPort } from "./live.js";
import type { MailboxDirectory, MailLog } from "./live.js";
import { createNexusTransport } from "./nexus-transport.js";
import type { ToolTransport } from "./nexus-transport.js";
import { createMailSink } from "./sink.js";

export { createMailSink } from "./sink.js";
export type { MailSink, SinkMessage } from "./sink.js";
export { createLiveMailPort } from "./live.js";
export type { MailboxDirectory, MailboxLink, MailLog } from "./live.js";

/** The platform's public address when the settings name none. */
const DEFAULT_NEXUS_BASE_URL = "https://api.nexusgpt.io";

/** A mailbox directory that knows no mailbox: every live call answers 'not connected' until one is wired. */
const NO_MAILBOXES: MailboxDirectory = { execute: async () => null };

/**
 * Supplier mail. The DEFAULT is the sink (stores, sends nothing, reads no real mailbox). Only TRAMP_MAIL_LIVE=yes
 * builds the live adapter; with 'yes' but no platform key the service still boots and /health says 'missing'.
 */
export function createMailPort(
  env: ServerEnv,
  deps: { directory?: MailboxDirectory; transport?: ToolTransport; log?: MailLog } = {},
): MailPort {
  if (env.TRAMP_MAIL_LIVE !== "yes") return createMailSink(makeClock(env));
  if (!hasNexus(env) || env.NEXUS_API_KEY === undefined) return missing();
  const transport = deps.transport ?? createNexusTransport({ apiKey: env.NEXUS_API_KEY, baseUrl: env.NEXUS_BASE_URL ?? DEFAULT_NEXUS_BASE_URL });
  return createLiveMailPort(env, {
    transport,
    directory: deps.directory ?? NO_MAILBOXES,
    log: deps.log ?? ((line) => console.error(line)),
  });
}

function missing(): MailPort {
  const refuse = (): never => {
    throw new ApiFailure("upstream_down", "the mailbox connector has no platform account");
  };
  return {
    describe: () => ({ state: "missing", note: "TRAMP_MAIL_LIVE is 'yes' but NEXUS_API_KEY is not set" }),
    searchBySupplierDomain: async () => refuse(),
    listByAddress: async () => refuse(),
    send: async () => refuse(),
    sent: async () => [],
  };
}
