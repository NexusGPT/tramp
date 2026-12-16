import { ApiFailure } from "../../ports/index.js";
import type { PushPort, ServerEnv } from "../../ports/index.js";
import { createApnsPush } from "./apns.js";
import type { ApnsTransport, PushLog } from "./apns.js";
import { parseApnsKey } from "./apns-token.js";
import { createFakePush } from "./fake.js";
import { http2Transport } from "./http2-transport.js";

export { documentMissingNotice, checkedNotice, displayDate } from "./notice.js";
export { apnsPayload } from "./payload.js";
export type { ApnsPayload } from "./payload.js";

type ApnsEnv = Pick<ServerEnv, "TRAMP_PUSH_MODE" | "APNS_KEY_ID" | "APNS_TEAM_ID" | "APNS_KEY_P8" | "APNS_BUNDLE_ID">;

/** The settings Apple's adapter lacks, by name. Never the value. */
export function missingApnsSettings(env: ApnsEnv): string[] {
  const named = { APNS_KEY_ID: env.APNS_KEY_ID, APNS_TEAM_ID: env.APNS_TEAM_ID, APNS_KEY_P8: env.APNS_KEY_P8, APNS_BUNDLE_ID: env.APNS_BUNDLE_ID };
  return Object.entries(named).filter(([, value]) => value === undefined || value.trim().length === 0).map(([name]) => name);
}

/** Apple's mode without a usable key: the service still boots; /health says 'missing'; a notify answers 502. */
function missingPush(why: string, log: PushLog): PushPort {
  return {
    describe: () => ({ state: "missing", note: `Apple notifications not configured: ${why}` }),
    notify: async () => {
      log("error", "push.not_configured", { reason: why });
      throw new ApiFailure("upstream_down", `Apple notifications are not configured: ${why}`);
    },
    sent: async () => [],
  };
}

/**
 * Lane adapter-push. TRAMP_PUSH_MODE=fake (default): records every notice, sends nothing.
 * TRAMP_PUSH_MODE=apns: Apple's notification service with the token key from APNS_* settings.
 */
export function createPushPort(env: ApnsEnv, deps: { transport?: ApnsTransport; log?: PushLog } = {}): PushPort {
  if (env.TRAMP_PUSH_MODE !== "apns") return createFakePush();
  const log: PushLog = deps.log ?? ((level, event, fields) => console[level](JSON.stringify({ level, event, ...fields })));
  const missing = missingApnsSettings(env);
  if (missing.length > 0) return missingPush(`${missing.join(", ")} not set`, log);
  const settings = { keyId: env.APNS_KEY_ID ?? "", teamId: env.APNS_TEAM_ID ?? "", keyP8: env.APNS_KEY_P8 ?? "", bundleId: env.APNS_BUNDLE_ID ?? "" };
  try {
    parseApnsKey(settings.keyP8);
  } catch (error) {
    return missingPush(error instanceof Error ? error.message : "APNS_KEY_P8 unreadable", log);
  }
  return createApnsPush(settings, deps.transport ?? http2Transport(), { log });
}
