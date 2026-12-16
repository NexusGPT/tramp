/**
 * The port that posts one notice to a subscriber's address (DEV-20, DEV-21): one HTTP POST of the raw body, a
 * 10-second limit (DEV_WEBHOOK_TIMEOUT_SECONDS). It answers the status code, or null on a timeout or a network
 * failure, with the time taken; it never throws (but for a test calling out, below), so a delivery row is always written.
 */
export interface NoticeSender {
  post(input: { url: string; headers: Record<string, string>; rawBody: string }): Promise<{ status: number | null; durationMs: number; error: string | null }>;
}

const TIMEOUT_MS = 10_000;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * No test reaches an outside address (CORE-SEAMS-V2 "Developer notices"): under the test runner the real sender THROWS
 * for any address but this machine's, so a test that would call out fails loudly instead of posting.
 */
export function refuseOutsideInTests(url: string): void {
  if (process.env.VITEST === undefined && process.env.NODE_ENV !== "test") return;
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    host = "";
  }
  if (!LOOPBACK.has(host)) throw new Error(`a test tried to post a developer notice to an outside address (${url}); every rig uses the notice sink`);
}

/** The real sender: Node's fetch, no redirect followed (a 3xx is an answer, never retried: DEV-21). */
export const fetchNoticeSender: NoticeSender = {
  async post({ url, headers, rawBody }) {
    refuseOutsideInTests(url);
    const started = Date.now();
    try {
      const res = await fetch(url, { method: "POST", headers, body: rawBody, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
      await res.arrayBuffer().catch(() => undefined);
      return { status: res.status, durationMs: Date.now() - started, error: null };
    } catch (error) {
      return { status: null, durationMs: Date.now() - started, error: error instanceof Error ? error.message : String(error) };
    }
  },
};
