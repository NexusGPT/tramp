import { secretBoxOf } from "../developer/domain/secret-box.js";
import { ApiFailure } from "../../ports/http.js";
import type { ServerEnv } from "../../ports/index.js";

/**
 * The software's key or token, as connection.secret_ciphertext (security-roles.md R17: encrypted with TRAMP_SECRET_KEY,
 * never in an answer, a log or an event). The box is the developer area's AES-256-GCM one (stored base64, nonce + tag +
 * ciphertext). The settings of the newest service built in this process are kept here: the jobs have no settings.
 */
let currentKey: string | undefined;

export function setSecretEnv(env: Pick<ServerEnv, "TRAMP_SECRET_KEY">): void {
  currentKey = env.TRAMP_SECRET_KEY;
}

const box = () => {
  if (currentKey === undefined) throw new ApiFailure("not_built", "storing an accounting software key needs TRAMP_SECRET_KEY on this copy");
  return secretBoxOf(currentKey);
};

/** The credential JSON sealed for storage, and the last 4 characters of the key the screens may show. */
export function sealCredential(credential: Record<string, string | null>, key: string | null): { ciphertext: string; last4: string | null } {
  return { ciphertext: box().seal(JSON.stringify(credential)).toString("base64"), last4: key === null ? null : key.slice(-4) };
}

/** The stored credential opened, or null when none is stored. A value sealed by another key answers null (sign in again). */
export function openCredential(ciphertext: string | null): string | null {
  if (ciphertext === null || ciphertext.length === 0) return null;
  try {
    return box().open(Buffer.from(ciphertext, "base64"));
  } catch {
    return null;
  }
}
