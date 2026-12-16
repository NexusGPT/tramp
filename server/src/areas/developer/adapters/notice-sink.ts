import type { ServerEnv } from "../../../ports/index.js";
import { fetchNoticeSender } from "./notice-sender.js";
import type { NoticeSender } from "./notice-sender.js";

/** One post the sink kept instead of sending. */
export interface SentNotice {
  url: string;
  headers: Record<string, string>;
  rawBody: string;
}

const KEPT_MAX = 1000;
const kept: SentNotice[] = [];

/**
 * The fake notice sender: it keeps each post in memory (the last 1,000), answers 200 and opens no connection. Every
 * rig and every build uses it unless TRAMP_WEBHOOK_LIVE is `yes` (noticeSenderOf), which no build or test sets.
 */
export const sinkNoticeSender: NoticeSender = {
  async post({ url, headers, rawBody }) {
    kept.push({ url, headers: { ...headers }, rawBody });
    if (kept.length > KEPT_MAX) kept.splice(0, kept.length - KEPT_MAX);
    return { status: 200, durationMs: 0, error: null };
  },
};

/** What the sink holds: a test reads a subscription's challenge and its delivered bodies here. */
export const noticeSink = {
  sent: (): readonly SentNotice[] => [...kept],
  to: (url: string): SentNotice[] => kept.filter((k) => k.url === url),
};

/**
 * The sender of this build: the real one only with TRAMP_WEBHOOK_LIVE=yes. ServerEnv does not carry that setting yet
 * (a core seam, named in the handoff), so today every build uses the sink: no notice leaves.
 */
export function noticeSenderOf(env: ServerEnv): NoticeSender {
  return (env as Record<string, unknown>).TRAMP_WEBHOOK_LIVE === "yes" ? fetchNoticeSender : sinkNoticeSender;
}
