import type { SenderPort, ServerEnv } from "../../ports/index.js";
import { createLiveSender } from "./live.js";
import { createSinkSender } from "./sink.js";

/**
 * Sign-in, sign-up and invite codes. The default is the SINK (stores, sends nothing). Only
 * TRAMP_SENDER_LIVE=yes selects the live sender, which sends through the SMTP_* account of the server settings.
 */
export function createSenderPort(env: ServerEnv): SenderPort {
  return env.TRAMP_SENDER_LIVE === "yes" ? createLiveSender(env) : createSinkSender(env);
}
