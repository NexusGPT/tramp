import type { ErrorCode, V2 } from "@tramp/contracts";
import { ApiFailure } from "../http.js";

/**
 * Seam 4 of version 2: errors. A refusal with a version 2 code. It IS an ApiFailure, so app.ts answers it: a code
 * version 1 knows goes through unchanged; `needs_ai_key` travels as `conflict` (the same HTTP 409) and
 * server/src/core/hooks.ts writes the version 2 code back into the body before it leaves (onError marks the call,
 * onSend rewrites the code).
 */
const V1_CARRIER: Partial<Record<V2.V2ErrorCode, ErrorCode>> = { needs_ai_key: "conflict" };
export class V2Failure extends ApiFailure {
  readonly v2Code: V2.V2ErrorCode;
  constructor(code: V2.V2ErrorCode, message: string, extra?: { fields?: Array<{ path: string; problem: string }> }) {
    super(V1_CARRIER[code] ?? (code as ErrorCode), message, extra);
    this.name = "V2Failure";
    this.v2Code = code;
  }
}
