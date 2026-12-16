import { isRecord, platformRequest, toolExecutePath, type PlatformConfig, type Result } from "./platform.js";

/**
 * Tool execute for the bank adapter: run ONE action (an operationId) of a custom tool the platform holds and
 * return the third party's own payload. Body { action, input: { ...flat parameters }, credentialId? }.
 * The answer's inner shape is not declared by the platform; the documented shapes are all read here
 * ({ success, result }, { status, output }, a JSON string, a Pipedream failure text). UNVERIFIED until the
 * first call with real keys.
 */
export type { Result } from "./platform.js";
export type NexusClientConfig = PlatformConfig;

export interface NexusCallError {
  /** transport: no answer · nexus: the platform refused · upstream: the third party answered with a failure. */
  kind: "transport" | "nexus" | "upstream";
  /** The HTTP status when one is known (the platform's, or the third party's read from the message). */
  status: number | null;
  /** The REAL message of the failing side, cut to 500 characters. Never carries a key. */
  message: string;
}

const MESSAGE_LIMIT = 500;
const NO_DATA = "The action completed but returned no data";
const FAILURE_MARKERS = ["Pipedream action failed:", "Pipedream action returned an error:"];

const cut = (text: string): string => (text.length > MESSAGE_LIMIT ? `${text.slice(0, MESSAGE_LIMIT)}…` : text);

function messageOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (isRecord(value)) {
    for (const key of ["message", "errorMessage", "error", "detail", "title"]) {
      const inner = value[key];
      if (typeof inner === "string" && inner.length > 0) return inner;
      if (isRecord(inner)) return messageOf(inner);
    }
  }
  return JSON.stringify(value) ?? "unknown error";
}

/** Third-party statuses travel inside the platform's message text ('… 401 …'); null when none is named. */
function statusIn(message: string): number | null {
  const match = /\b([45]\d\d)\b/.exec(message);
  return match?.[1] === undefined ? null : Number(match[1]);
}

const upstream = (raw: unknown): Result<never, NexusCallError> => {
  const message = cut(messageOf(raw));
  return { ok: false, error: { kind: "upstream", status: statusIn(message), message } };
};

/**
 * Reads the platform's answer down to the third party's own payload. `null` = it sent no body (a 204: end of
 * the pages, no account, nothing pending). Exported for the spec, which feeds it each documented shape.
 */
export function unwrapExecute(json: unknown): Result<unknown, NexusCallError> {
  let inner: unknown = json;
  if (isRecord(inner) && inner.success === true && "data" in inner) inner = inner.data;
  if (!isRecord(inner)) return { ok: true, value: inner ?? null };
  if (inner.success === false || inner.status === "error") return upstream(inner.error ?? inner.result ?? inner.output ?? inner);

  let payload: unknown = "result" in inner ? inner.result : "output" in inner ? inner.output : inner;
  if (typeof payload === "string") {
    const text = payload;
    if (FAILURE_MARKERS.some((marker) => text.startsWith(marker))) return upstream(text);
    if (text.trim() === "" || text.startsWith(NO_DATA)) return { ok: true, value: null };
    try {
      payload = JSON.parse(text);
    } catch {
      // a plain string answer (a pilot message) stays a string
    }
  }
  if (isRecord(payload) && Array.isArray(payload.os)) {
    const failed = payload.os.find((entry: unknown) => isRecord(entry) && entry.k === "error");
    if (failed !== undefined) return upstream(failed);
  }
  return { ok: true, value: payload ?? null };
}

export async function call(config: NexusClientConfig, method: "GET" | "POST", path: string, body: unknown): Promise<Result<unknown, NexusCallError>> {
  const answer = await platformRequest(config, method, path, body);
  if (answer.kind === "transport") return { ok: false, error: { kind: "transport", status: null, message: cut(answer.message) } };
  const { status, text } = answer;
  if (!answer.ok) {
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // keep the raw text
    }
    return { ok: false, error: { kind: "nexus", status, message: cut(messageOf(parsed) || `HTTP ${status}`) } };
  }
  if (text.trim() === "") return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, error: { kind: "nexus", status, message: cut(`unreadable answer: ${text}`) } };
  }
}

/** Runs one action and returns the third party's payload. */
export async function executeAction(
  config: NexusClientConfig,
  request: { toolId: string; action: string; input: Record<string, unknown>; credentialId?: string },
): Promise<Result<unknown, NexusCallError>> {
  const body = { action: request.action, input: request.input, ...(request.credentialId === undefined ? {} : { credentialId: request.credentialId }) };
  const answer = await call(config, "POST", toolExecutePath(request.toolId), body);
  return answer.ok ? unwrapExecute(answer.value) : answer;
}
