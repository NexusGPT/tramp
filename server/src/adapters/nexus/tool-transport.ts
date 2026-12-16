import { isRecord, platformRequest, toolExecutePath, type Result } from "./platform.js";

/**
 * Tool execute for the mail adapter: POST /tools/{toolId}/execute, body { action, input, credentialId }.
 * It never picks a connection itself: every call names the credential, because an unnamed call runs on the
 * organisation's FIRST credential of the tool, which may be somebody else's mailbox (never a fallback).
 */
export type { Result } from "./platform.js";
export { isRecord } from "./platform.js";

export interface ToolCall {
  toolId: string;
  action: string;
  credentialId: string;
  input: Record<string, unknown>;
}

/** What went wrong, with the REAL answer body (never only the status). */
export interface TransportError {
  status: number | null;
  body: string;
}

export interface ToolTransport {
  execute(call: ToolCall): Promise<Result<unknown, TransportError>>;
}

export function createNexusTransport(input: { apiKey: string; baseUrl: string; fetchImpl?: typeof fetch }): ToolTransport {
  return {
    async execute(call) {
      if (call.credentialId.length === 0) return { ok: false, error: { status: null, body: "no credential named: refused" } };
      const answer = await platformRequest(
        { baseUrl: input.baseUrl, apiKey: input.apiKey, ...(input.fetchImpl === undefined ? {} : { fetchImpl: input.fetchImpl }) },
        "POST",
        toolExecutePath(call.toolId),
        { action: call.action, input: call.input, credentialId: call.credentialId },
      );
      if (answer.kind === "transport") return { ok: false, error: { status: null, body: answer.message } };
      if (!answer.ok) return { ok: false, error: { status: answer.status, body: answer.text } };
      return unwrap(answer.text, answer.status);
    },
  };
}

/** The answer is `{ data: { success, result } }` on the wire, `{ success, result }` as the client prints it. */
function unwrap(text: string, status: number): Result<unknown, TransportError> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: { status, body: `not JSON: ${text.slice(0, 500)}` } };
  }
  const envelope = isRecord(parsed) && isRecord(parsed.data) ? parsed.data : parsed;
  if (!isRecord(envelope) || envelope.success !== true) return { ok: false, error: { status, body: text.slice(0, 2000) } };
  return { ok: true, value: envelope.result };
}
