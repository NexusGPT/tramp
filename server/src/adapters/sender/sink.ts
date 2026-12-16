import type { IsoDateTime } from "@tramp/contracts";
import { makeClock } from "../../ports/clock.js";
import type { SenderPort, ServerEnv } from "../../ports/index.js";
import { parseCodeMail } from "./message.js";

/** The sink keeps the latest codes only, so a long-running copy without an account does not grow for ever. */
export const SINK_KEEPS = 500;

/**
 * The default sender: it stores each code mail and sends nothing (docs/DIGEST.md trap 1).
 * Tests read sign-in and invite codes from `sent()`. It never logs a code.
 */
export function createSinkSender(env: ServerEnv): SenderPort {
  const clock = makeClock(env);
  const stored: Array<{ to: string; code: string; purpose: string; at: IsoDateTime }> = [];
  return {
    describe: () => ({ state: "sink", note: "stores sign-in and invite codes and sends nothing (TRAMP_SENDER_LIVE is not yes)" }),
    sendCode: async (input) => {
      const mail = parseCodeMail(input);
      stored.push({ to: mail.to, code: mail.code, purpose: mail.purpose, at: clock.now() });
      if (stored.length > SINK_KEEPS) stored.splice(0, stored.length - SINK_KEEPS);
    },
    sent: async () => stored.map((entry) => ({ ...entry })),
  };
}
