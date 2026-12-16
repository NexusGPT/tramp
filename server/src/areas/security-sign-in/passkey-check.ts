import { verifyAuthenticationResponse } from "@simplewebauthn/server";
import type { CoreDatabase } from "../../core/index.js";
import type { ServerEnv } from "../../ports/index.js";
import type { SignInPerson } from "./stores/person-store.js";
import { advanceCounter, markPasskeyUsed, passkeyByCredentialId } from "./stores/passkey-store.js";
import { challengeMatches, reasonOf, relyingParty, signInAnswerOf } from "./webauthn.js";

/**
 * One passkey answer, for a sign-in or a step-up: in the browser's shape; a credential of THIS person (another
 * person's or organisation's is refused); origin, RP id, challenge and signature checked by @simplewebauthn/server
 * with user verification required; the stored sign counter moved forward (compare and set). Never throws for a bad
 * answer: it says why.
 */
export async function checkPasskeyAnswer(
  db: CoreDatabase,
  input: { env: ServerEnv; person: SignInPerson; held: { codeSha256: string | null; codeExpiresAt: string | null }; raw: unknown; now: string },
): Promise<{ ok: true } | { ok: false; why: string }> {
  const { person, now } = input;
  const response = signInAnswerOf(input.raw);
  if (response === null) return { ok: false, why: "the passkey answer is not in the browser's shape" };
  const key = await passkeyByCredentialId(db, response.id);
  if (key === null || key.personId !== person.id || key.organisationId !== person.organisationId) return { ok: false, why: "this passkey is not yours" };
  const rp = relyingParty(input.env);
  let newCounter: number;
  try {
    const checked = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challengeMatches(input.held, now),
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      credential: { id: key.credentialId, publicKey: new Uint8Array(Buffer.from(key.publicKey, "base64")), counter: key.counter, transports: key.transports },
      requireUserVerification: true,
    });
    if (!checked.verified) return { ok: false, why: "the passkey answer was refused" };
    newCounter = checked.authenticationInfo.newCounter;
  } catch (error) {
    return { ok: false, why: `the passkey answer was refused: ${reasonOf(error)}` };
  }
  // An authenticator that keeps no counter sends 0 every time; any other must move the stored count forward.
  const grew = key.counter === 0 && newCounter === 0 ? (await markPasskeyUsed(db, key.id, now), true) : await advanceCounter(db, key.id, { from: key.counter, to: newCounter, now });
  return grew ? { ok: true } : { ok: false, why: "the sign counter did not grow: this passkey may be copied" };
}
