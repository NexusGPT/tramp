/**
 * The one door from tramp to the Nexus platform's public API (docs/CONTRACT-DELTAS.md 13: shared by the mail
 * and the bank adapters). Route and header read from the platform's own client (@agent-nexus/cli 1.15.1):
 *   {NEXUS_BASE_URL}/api/public/v1/<path>   header `api-key`
 * tramp holds only the Nexus key; a mailbox's or a bank's own keys stay in the platform's credential.
 * A failure keeps the REAL answer (status and body), never only the status, and never the key.
 */

/** The platform's public address when NEXUS_BASE_URL is not set (docs/CONSTANTS.md C51). */
export const NEXUS_DEFAULT_BASE_URL = "https://api.nexusgpt.io";

/** One platform call waits at most this long: the platform runs the action against the third party (C50). */
export const PLATFORM_CALL_TIMEOUT_MS = 120_000;

export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

export interface PlatformConfig {
  baseUrl: string;
  apiKey: string;
  /** Injected in tests to reach a local stand-in; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** An answer of the platform, read as text; or no answer at all (`transport`, with the network cause). */
export type PlatformAnswer = { kind: "answer"; status: number; ok: boolean; text: string } | { kind: "transport"; message: string };

export function platformUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/api/public/v1${path}`;
}

/** The path of the tool-execute route, the one call both adapters make. */
export function toolExecutePath(toolId: string): string {
  return `/tools/${encodeURIComponent(toolId)}/execute`;
}

export async function platformRequest(config: PlatformConfig, method: "GET" | "POST", path: string, body?: unknown): Promise<PlatformAnswer> {
  const doFetch = config.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await doFetch(platformUrl(config.baseUrl, path), {
      method,
      headers: {
        "api-key": config.apiKey,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(config.timeoutMs ?? PLATFORM_CALL_TIMEOUT_MS),
    });
  } catch (error: unknown) {
    return { kind: "transport", message: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
  }
  return { kind: "answer", status: response.status, ok: response.ok, text: await response.text() };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
