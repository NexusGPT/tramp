import { z } from "zod";
import { Me } from "../organisation-model.js";
import { Email, IsoDateTime } from "../primitives.js";

/** Sign-in by a one-time code sent by email (R-018). */
export const RequestCodeBody = z
  .object({
    email: Email,
    purpose: z.enum(["sign_in", "sign_up"]).describe("sign_up sends a code to an email no organisation knows yet."),
  })
  .strict();
/** The same answer for an invited and an uninvited email: no account listing. */
export const RequestCodeResponse = z.object({ sent: z.literal(true) }).strict();

export const OpenSessionBody = z
  .object({
    email: Email,
    code: z.string().regex(/^\d{6}$/).describe("The 6-digit code from the email."),
    deviceToken: z
      .string()
      .regex(/^[A-Za-z0-9_-]{8,128}$/)
      .optional()
      .describe("The random value this browser or app keeps for itself; a device trusted after a second step skips it (security-roles.md SEC-16). Only its hash is stored."),
  })
  .strict();
export const SessionResponse = z
  .object({
    token: z.string().min(20).describe("Bearer token; the phone keeps it in the Keychain."),
    expiresAt: IsoDateTime,
    me: Me,
  })
  .strict();
export const SignOutResponse = z.object({ signedOut: z.literal(true) }).strict();
/**
 * A sign-in whose email code proved WHO signs in, but which needs a second step first (security-roles.md rule R11,
 * SEC-16): no session yet. POST /v1/auth/second-step with the pendingToken finishes it.
 */
export const SecondStepAsked = z
  .object({
    secondStep: z.array(z.enum(["authenticator", "passkey", "email_code", "iphone"])).min(1).describe("The second steps this person can give (passkey: POST /v1/auth/passkey/options with the pendingToken, then /verify)."),
    pendingToken: z.string().min(16).describe("Carries the sign-in to POST /v1/auth/second-step; lives 10 minutes."),
    signInApprovalId: z
      .string()
      .regex(/^sap_[0-9a-z]{6,40}$/)
      .optional()
      .describe("With iphone: the approval request sent to the person's iPhone (GET /v1/auth/sign-in-approvals/{id} with the pendingToken)."),
    number: z.number().int().min(10).max(99).optional().describe("With iphone: the number the computer shows; the person picks it among three on the iPhone."),
  })
  .strict();
/** POST /v1/auth/session: the session, or the second step it needs first. Every answer valid before stays valid. */
export const OpenSessionAnswer = z.union([SessionResponse, SecondStepAsked]);
