import type tls from "node:tls";
import { ApiFailure } from "../../ports/index.js";
import type { SenderPort, ServerEnv } from "../../ports/index.js";
import { composeCodeMail, parseCodeMail } from "./message.js";
import { smtpSend } from "./smtp.js";
import type { SmtpSettings } from "./smtp.js";

/** One SMTP conversation may take this long before the sender answers upstream_down. */
export const SEND_TIMEOUT_MS = 15_000;
/** Port when SMTP_PORT is not set: submission with STARTTLS. */
export const DEFAULT_SMTP_PORT = 587;

/** Options only tests pass; the service passes none. */
export interface LiveSenderOptions {
  timeoutMs?: number;
  tls?: tls.ConnectionOptions;
  log?: (line: string) => void;
}

type Account = Omit<SmtpSettings, "timeoutMs" | "tls"> & { from: string };

/** The sending account from the server settings, or the names of the settings that are missing (never their values). */
export function readAccount(env: ServerEnv): { account: Account } | { missing: string[] } {
  const required = { SMTP_HOST: env.SMTP_HOST, SMTP_USER: env.SMTP_USER, SMTP_PASSWORD: env.SMTP_PASSWORD, SMTP_FROM: env.SMTP_FROM };
  const missing = Object.entries(required)
    .filter(([, value]) => value === undefined || value.length === 0)
    .map(([name]) => name);
  if (missing.length > 0 || !env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASSWORD || !env.SMTP_FROM) return { missing };
  const from = env.SMTP_FROM;
  return {
    account: {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT ?? DEFAULT_SMTP_PORT,
      user: env.SMTP_USER,
      password: env.SMTP_PASSWORD,
      heloName: from.slice(from.lastIndexOf("@") + 1),
      from,
    },
  };
}

/**
 * The live sender: sends each code mail through the small sending account (SMTP_HOST, SMTP_PORT, SMTP_USER,
 * SMTP_PASSWORD, SMTP_FROM). It REFUSES TO START unless TRAMP_SENDER_LIVE is 'yes', which no build or test sets.
 * Missing settings do not stop the boot: /health says 'missing' and each send answers upstream_down.
 */
export function createLiveSender(env: ServerEnv, options: LiveSenderOptions = {}): SenderPort {
  if (env.TRAMP_SENDER_LIVE !== "yes") {
    throw new Error("the live code sender refuses to start: TRAMP_SENDER_LIVE is not 'yes'");
  }
  const log = options.log ?? ((line: string) => console.error(line));
  const found = readAccount(env);
  if ("missing" in found) {
    const note = `TRAMP_SENDER_LIVE is yes but ${found.missing.join(", ")} ${found.missing.length === 1 ? "is" : "are"} not set`;
    return {
      describe: () => ({ state: "missing", note }),
      sendCode: async (input) => {
        parseCodeMail(input);
        log(`[sender] not sent: ${note}`);
        throw new ApiFailure("upstream_down", "the code sender is not configured");
      },
      sent: async () => [],
    };
  }
  const { from, ...account } = found.account;
  const settings: SmtpSettings = { ...account, timeoutMs: options.timeoutMs ?? SEND_TIMEOUT_MS, tls: options.tls };
  return {
    describe: () => ({ state: "live", note: "sends sign-in and invite codes through the sending account" }),
    sendCode: async (input) => {
      const mail = parseCodeMail(input);
      try {
        await smtpSend(settings, { from, to: mail.to, data: composeCodeMail(mail, from, new Date()) });
      } catch (error: unknown) {
        // The log carries the server's real reply; the password and the code never reach it.
        log(`[sender] ${mail.purpose} code to ${mail.to} not sent: ${error instanceof Error ? error.message : String(error)}`);
        throw new ApiFailure("upstream_down", "the code sender did not answer");
      }
    },
    sent: async () => [],
  };
}
