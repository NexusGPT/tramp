import type { CoreDatabase } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { SIGN_IN_LOCK_MINUTES, SIGN_IN_MAX_WRONG_CODES } from "../constants.js";
import { claimCodeTry, lockFromClaim, withdrawClaim } from "../stores/code-lock-store.js";
import type { PendingRow } from "../stores/pending-store.js";
import type { SignInPerson } from "../stores/person-store.js";

const LOCK_MS = SIGN_IN_LOCK_MINUTES * 60_000;

/**
 * H11, per person: SIGN_IN_MAX_WRONG_CODES wrong codes (second step and step-up) within SIGN_IN_LOCK_MINUTES lock the
 * PERSON for SIGN_IN_LOCK_MINUTES, whatever pending sign-in or session they came through. Each try is claimed before
 * its code is checked (code-lock-store.ts), so tries sent at once cannot all be checked: at most
 * SIGN_IN_MAX_WRONG_CODES are. While locked, every code (the right one too) is refused with the seconds left.
 * `isRight` runs only for a claimed try; a right code withdraws its claim.
 */
export async function checkCodeUnderLock(
  db: CoreDatabase,
  person: SignInPerson,
  where: Pick<PendingRow, "method" | "ip" | "device" | "deviceHash">,
  kind: "authenticator" | "email_code",
  now: string,
  isRight: () => Promise<boolean>,
): Promise<void> {
  const claim = await claimCodeTry(db, { organisationId: person.organisationId, personId: person.id, ...where, kind, now, max: SIGN_IN_MAX_WRONG_CODES, lockMs: LOCK_MS });
  if ("lockedForMs" in claim) throw new ApiFailure("not_allowed", "too many wrong codes", { retryAfterSeconds: Math.ceil(claim.lockedForMs / 1000) });
  if (await isRight()) {
    await withdrawClaim(db, claim.id);
    return;
  }
  if (claim.number >= SIGN_IN_MAX_WRONG_CODES) {
    await lockFromClaim(db, claim.id);
    throw new ApiFailure("not_allowed", "too many wrong codes", { retryAfterSeconds: SIGN_IN_LOCK_MINUTES * 60 });
  }
  throw new ApiFailure("not_allowed", "wrong code");
}
