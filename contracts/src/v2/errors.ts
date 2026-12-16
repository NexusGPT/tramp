import { z } from "zod";
import { ERROR_STATUS, ERROR_WORDING } from "../errors.js";

/**
 * The error words of version 2: version 1's nine codes plus `needs_ai_key` (02-REGISTRY.md part 4 "AI": a request
 * that cannot work without an AI key answers needs_ai_key, HTTP 409). The tables are TOTAL: a new code is a build
 * error until it has its status and its wording. Every screen shows V2_ERROR_WORDING[code], never the message.
 */
export const V2_ERROR_STATUS = { ...ERROR_STATUS, needs_ai_key: 409 } as const;
export type V2ErrorCode = keyof typeof V2_ERROR_STATUS;
export const V2_ERROR_CODES = Object.keys(V2_ERROR_STATUS) as V2ErrorCode[];
export const V2ErrorCodeSchema = z.enum(V2_ERROR_CODES as [V2ErrorCode, ...V2ErrorCode[]]);

export const V2_ERROR_WORDING: Record<V2ErrorCode, string> = {
  ...ERROR_WORDING,
  needs_ai_key: "This needs an AI key. An admin adds one in Settings.",
};

/** The error body of version 2: version 1's ApiError plus `errorId` (developer-platform.md DEV-13), optional. */
export const V2ApiError = z
  .object({
    error: z
      .object({
        code: V2ErrorCodeSchema,
        message: z.string(),
        fields: z.array(z.object({ path: z.string(), problem: z.string() }).strict()).optional(),
        retryAfterSeconds: z.number().int().min(1).optional(),
        errorId: z.string().min(1).optional().describe("The id of the log line of this error (DEV-13)."),
      })
      .strict(),
  })
  .strict();
export type V2ApiError = z.infer<typeof V2ApiError>;
