import { z } from "zod";

/**
 * The one error vocabulary (docs/CONTRACT.md "## Errors").
 * Six domain codes (`needs_organisation`: a right sign-in code for an email that has no organisation yet; the code is not used up, the app opens First set-up), plus three transport codes: `signed_out` (no or expired session), `not_built`
 * (a stub route of wave 0; none may remain at release) and `internal` (a defect of tramp itself, logged with its real body).
 * The status table is TOTAL: a new code is a build error until it has its HTTP status.
 */
export const ERROR_STATUS = {
  not_found: 404,
  not_allowed: 403,
  conflict: 409,
  invalid: 400,
  upstream_down: 502,
  needs_organisation: 409,
  signed_out: 401,
  not_built: 501,
  internal: 500,
} as const;
export type ErrorCode = keyof typeof ERROR_STATUS;

export const ErrorCodeSchema = z.enum([
  "not_found",
  "not_allowed",
  "conflict",
  "invalid",
  "upstream_down",
  "needs_organisation",
  "signed_out",
  "not_built",
  "internal",
]);

/** The one wording each screen shows for a code. Seams check every screen uses these words. */
export const ERROR_WORDING: Record<ErrorCode, string> = {
  not_found: "We could not find this.",
  not_allowed: "You cannot do this.",
  conflict: "Someone changed this in the meantime. Pull to refresh.",
  invalid: "Some details are not right.",
  upstream_down: "The bank or mailbox is not answering. Try again in a few minutes.",
  needs_organisation: "This email has no organisation yet. Create one to start.",
  signed_out: "Please sign in again.",
  not_built: "This part of tramp is not built yet.",
  internal: "Something went wrong on our side. Try again.",
};

export const ApiError = z
  .object({
    error: z
      .object({
        code: ErrorCodeSchema,
        message: z.string().describe("A sentence for logs and support; screens show ERROR_WORDING[code]."),
        fields: z
          .array(z.object({ path: z.string(), problem: z.string() }).strict())
          .optional()
          .describe("Only with code 'invalid': which input fields are wrong."),
        retryAfterSeconds: z.number().int().min(1).optional().describe("Only with a sign-in lockout."),
      })
      .strict(),
  })
  .strict()
  .describe("Every error answer of tramp's service has this shape.");
export type ApiError = z.infer<typeof ApiError>;

export function apiError(code: ErrorCode, message: string): ApiError {
  return { error: { code, message } };
}
