import { ApiFailure } from "../../ports/index.js";
import type { PushPort } from "../../ports/index.js";
import { providerTokens } from "./apns-token.js";
import type { ApnsKeySettings } from "./apns-token.js";
import { checkedNotice } from "./notice.js";
import { apnsPayloadBytes } from "./payload.js";

export const APNS_PRODUCTION = "https://api.push.apple.com";
export const APNS_SANDBOX = "https://api.sandbox.push.apple.com";

export interface ApnsRequest {
  origin: string;
  path: string;
  headers: Record<string, string>;
  body: string;
}
export interface ApnsAnswer {
  status: number;
  /** Apple's answer body: on a refusal `{ "reason": "BadDeviceToken" }`. */
  body: string;
}
/** One HTTP/2 POST to Apple. Throws when Apple does not answer (network, timeout). */
export type ApnsTransport = (request: ApnsRequest) => Promise<ApnsAnswer>;
export type PushLog = (level: "warn" | "error", event: string, fields: Record<string, string | number>) => void;

export interface ApnsSettings extends ApnsKeySettings {
  bundleId: string;
}

type Outcome = { kind: "delivered"; origin: string } | { kind: "gone"; reason: string } | { kind: "failed"; reason: string };

const defaultLog: PushLog = (level, event, fields) => {
  const line = JSON.stringify({ level, event, ...fields });
  if (level === "error") console.error(line);
  else console.warn(line);
};

function reasonOf(answer: ApnsAnswer): string {
  try {
    const parsed: unknown = JSON.parse(answer.body);
    if (typeof parsed === "object" && parsed !== null && "reason" in parsed && typeof parsed.reason === "string") return parsed.reason;
  } catch {
    // Apple answered without a JSON body: the status alone names the refusal.
  }
  return answer.body.length > 0 ? answer.body.slice(0, 200) : `status ${answer.status}`;
}

/**
 * Apple's notification service (TRAMP_PUSH_MODE=apns). Each token goes to the production service first;
 * a token Apple calls BadDeviceToken there is retried once on the sandbox service (a phone running a
 * development build). The port does not carry each token's environment: see the lane report.
 */
export function createApnsPush(settings: ApnsSettings, transport: ApnsTransport, options: { log?: PushLog; nowSeconds?: () => number } = {}): PushPort {
  const log = options.log ?? defaultLog;
  const tokens = providerTokens(settings, options.nowSeconds);

  async function attempt(origin: string, deviceToken: string, body: string): Promise<{ answer: ApnsAnswer } | { error: string }> {
    for (let round = 0; round < 2; round += 1) {
      const request: ApnsRequest = {
        origin,
        path: `/3/device/${deviceToken}`,
        headers: {
          authorization: `bearer ${tokens.token()}`,
          "apns-topic": settings.bundleId,
          "apns-push-type": "alert",
          "apns-priority": "10",
          "content-type": "application/json",
        },
        body,
      };
      let answer: ApnsAnswer;
      try {
        answer = await transport(request);
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
      if (answer.status === 403 && reasonOf(answer) === "ExpiredProviderToken" && round === 0) {
        tokens.renew();
        continue;
      }
      return { answer };
    }
    return { error: "ExpiredProviderToken twice" };
  }

  async function sendOne(deviceToken: string, body: string): Promise<Outcome> {
    let origin = APNS_PRODUCTION;
    let result = await attempt(origin, deviceToken, body);
    if ("answer" in result && result.answer.status === 400 && reasonOf(result.answer) === "BadDeviceToken") {
      origin = APNS_SANDBOX;
      result = await attempt(origin, deviceToken, body);
    }
    if ("error" in result) return { kind: "failed", reason: `no answer from ${origin}: ${result.error}` };
    const { answer } = result;
    if (answer.status === 200) return { kind: "delivered", origin };
    const reason = reasonOf(answer);
    if (answer.status === 410 || reason === "BadDeviceToken" || reason === "Unregistered") return { kind: "gone", reason };
    return { kind: "failed", reason: `${answer.status} ${reason}` };
  }

  return {
    describe: () => ({ state: "live", note: `Apple notification service, topic ${settings.bundleId}` }),
    notify: async (notice) => {
      const kept = checkedNotice(notice);
      const body = apnsPayloadBytes(kept);
      let delivered = 0;
      const failures: string[] = [];
      for (const deviceToken of kept.deviceTokens) {
        const outcome = await sendOne(deviceToken, body);
        const tokenEnd = deviceToken.slice(-6);
        if (outcome.kind === "delivered") delivered += 1;
        else if (outcome.kind === "gone") log("warn", "push.token_gone", { tokenEnd, reason: outcome.reason });
        else {
          failures.push(outcome.reason);
          log("error", "push.not_delivered", { tokenEnd, reason: outcome.reason });
        }
      }
      if (delivered === 0 && failures.length > 0) {
        throw new ApiFailure("upstream_down", `Apple's notification service did not deliver: ${failures[0] ?? "unknown"}`);
      }
      return { delivered };
    },
    sent: async () => [],
  };
}
