import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { z } from "zod";
import type { CoreDatabase } from "../../core/index.js";
import type { ServerEnv } from "../../ports/index.js";
import { PASSKEY_CHALLENGE_SECONDS, PENDING_SIGN_IN_MINUTES } from "./constants.js";
import { methodsFor } from "./methods.js";
import { newToken, tokenHash } from "./secret-box.js";
import { addPending, setPendingCode } from "./stores/pending-store.js";
import type { SignInPerson } from "./stores/person-store.js";
import { readSecuritySetting } from "./stores/settings-store.js";

/**
 * Passkeys through @simplewebauthn/server (14.1.0): the library checks the origin, the RP id, the challenge and the
 * signature. tramp keeps each challenge as its hash on a pending sign-in, valid PASSKEY_CHALLENGE_SECONDS and used
 * once (the pending sign-in ends with the answer), and checks that the sign counter grows and that the credential is
 * the signing-in person's own.
 *
 * The two ceremonies hold their challenge on a pending sign-in of their OWN method (PASSKEY_CEREMONIES). A challenge
 * is public (the browser receives it), so such a pending sign-in never answers the second step, the emailed code or
 * the iPhone (second-step.ts pendingOrRefuse). The step-up rows (step-up.ts) are in the same list for the same reason,
 * and so is a pending sign-in refused on the iPhone ("phone_refused"): it can only report "refused".
 */
export const PASSKEY_CEREMONIES: readonly string[] = ["passkey_challenge", "passkey_registration", "step_up_email", "step_up_passkey", "step_up_proof", "phone_refused", "passkey_second"];
export function relyingParty(env: ServerEnv): { rpID: string; origin: string; rpName: string } {
  const url = new URL(env.TRAMP_PUBLIC_URL ?? "http://localhost:3000");
  return { rpID: url.hostname, origin: url.origin, rpName: "tramp" };
}

/** A pending ceremony (sign-in or registration) holding the challenge's hash; returns its token. */
export async function holdChallenge(
  db: CoreDatabase,
  input: { organisationId: string; personId: string; kind: "passkey_challenge" | "passkey_registration"; challenge: string; ip: string; device: string; now: string },
): Promise<string> {
  const token = newToken();
  const nowMs = Date.parse(input.now);
  await addPending(db, tokenHash(token), {
    organisationId: input.organisationId,
    personId: input.personId,
    method: input.kind,
    deviceHash: null,
    device: input.device,
    ip: input.ip,
    expiresAt: new Date(nowMs + PENDING_SIGN_IN_MINUTES * 60_000).toISOString(),
  });
  await setPendingCode(db, tokenHash(token), { codeSha256: tokenHash(input.challenge), expiresAt: new Date(nowMs + PASSKEY_CHALLENGE_SECONDS * 1000).toISOString() });
  return token;
}

/** The challenge check the library calls: the hash of the challenge in the answer equals the held one, still valid. */
export function challengeMatches(held: { codeSha256: string | null; codeExpiresAt: string | null }, now: string): (challenge: string) => boolean {
  return (challenge) => held.codeSha256 !== null && held.codeExpiresAt !== null && Date.parse(held.codeExpiresAt) > Date.parse(now) && tokenHash(challenge) === held.codeSha256;
}

/** SEC-09: a passkey follows the email code. A person whose methods leave out the email code has no passkey sign-in. */
export async function passkeyAllowed(db: CoreDatabase, person: SignInPerson): Promise<boolean> {
  const setting = await readSecuritySetting(db, person.organisationId);
  return methodsFor({ roleKey: person.roleKey, saved: setting.methodsByRole, isException: setting.methodExceptions.includes(person.id) }).includes("email_code");
}

const B64URL = z.string().regex(/^[A-Za-z0-9_-]+$/).max(65_536);
const ID = B64URL.max(1024);
const AssertionAnswer = z.object({
  id: ID,
  rawId: ID,
  type: z.literal("public-key"),
  response: z.object({ clientDataJSON: B64URL, authenticatorData: B64URL, signature: B64URL, userHandle: ID.optional() }),
});
const AttestationAnswer = z.object({
  id: ID,
  rawId: ID,
  type: z.literal("public-key"),
  response: z.object({ clientDataJSON: B64URL, attestationObject: B64URL, transports: z.array(z.string().max(20)).max(8).optional() }),
});

/** A sign-in answer in the browser's JSON shape, or null; extensions are not used and are dropped. */
export function signInAnswerOf(raw: unknown): AuthenticationResponseJSON | null {
  const p = AssertionAnswer.safeParse(raw);
  return p.success ? { ...p.data, clientExtensionResults: {} } : null;
}

/** A registration answer in the browser's JSON shape, or null. */
export function registrationAnswerOf(raw: unknown): RegistrationResponseJSON | null {
  const p = AttestationAnswer.safeParse(raw);
  return p.success ? { ...p.data, clientExtensionResults: {} } : null;
}

export const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
