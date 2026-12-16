/**
 * The constants of sign-in (docs/spec/security-roles.md section 7 "Constants"). Each is a number the spec names;
 * a change here changes the rule everywhere it is read.
 */

/** MAX_AUTHENTICATORS (Ramp mfa:7): authenticator apps one person may hold. */
export const MAX_AUTHENTICATORS = 5;
/** TRUST_DEVICE_DAYS: a device trusted after a second step skips it for this many days, until a reset. */
export const TRUST_DEVICE_DAYS = 30;
/** PROTECT_LINK_HOURS (Ramp signin:13): the "This was not me" link of a sign-in alert lives this long. */
export const PROTECT_LINK_HOURS = 48;
/** SECOND_STEP_CODE_VALID_MINUTES: an emailed second-step code, and the pending sign-in it belongs to. */
export const SECOND_STEP_CODE_VALID_MINUTES = 5;
/** PENDING_SIGN_IN_MINUTES: a first step waits this long for its second step. */
export const PENDING_SIGN_IN_MINUTES = 10;
/** SIGN_IN_MAX_WRONG_CODES (version 1 C13): wrong second-step codes before a lock. */
export const SIGN_IN_MAX_WRONG_CODES = 5;
/** SIGN_IN_LOCK_MINUTES (version 1 C14): the lock after too many wrong codes. */
export const SIGN_IN_LOCK_MINUTES = 15;
/** RISK_REFUSED_TRIES: refused sign-ins in the last day that make a Google or Microsoft sign-in ask a second step. */
export const RISK_REFUSED_TRIES = 3;
/** SIGN_IN_APPROVAL_SECONDS (Ramp appappr:23): an iPhone approval waits this long. */
export const SIGN_IN_APPROVAL_SECONDS = 300;
/** SIGN_IN_APPROVAL_ON default (mobile-app.md Q2): on for finance leads who registered an iPhone. */
export const SIGN_IN_APPROVAL_ROLES: readonly string[] = ["finance_lead"];
/** PASSKEY_CHALLENGE_SECONDS: a passkey challenge (sign-in or registration) is answered within this time, once. */
export const PASSKEY_CHALLENGE_SECONDS = 300;
/** STEP_UP_MINUTES (spec constant, `[proposed]`): a step-up proof lets the SAME session add an app or a passkey this long. */
export const STEP_UP_MINUTES = 10;
/** OAUTH_STATE_MINUTES: the signed state of a Google or Microsoft sign-in is accepted this long. */
export const OAUTH_STATE_MINUTES = 10;

/** The sign-in methods a role may allow (security_setting.methods_by_role values). */
export const SIGN_IN_METHODS = ["email_code", "google", "microsoft", "saml"] as const;
export type SignInMethod = (typeof SIGN_IN_METHODS)[number];
/** A first step: a method set per role, or a passkey (not set per role: it follows the email code, SEC-09). */
export type FirstStepMethod = SignInMethod | "passkey";

/** The role keys methods_by_role may name: version 1's roles and the built-in roles of rule R4. */
export const ROLE_KEYS = [
  "owner",
  "admin",
  "finance_lead",
  "member",
  "employee",
  "accountant",
  "bookkeeper",
  "it_admin",
  "view_only_admin",
  "guest",
] as const;

/** With no setting saved, every role signs in with the email code, Google and Microsoft. */
export const DEFAULT_METHODS: readonly SignInMethod[] = ["email_code", "google", "microsoft"];
