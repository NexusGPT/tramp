/** The three passkey calls as a browser makes them, against the test service (harness.ts). */
import { createHash } from "node:crypto";
import type { Rig } from "./harness.js";
import type { SoftPasskey } from "./soft-passkey.js";

const challengeOf = (options: unknown): string => (typeof options === "object" && options !== null && "challenge" in options ? String(options.challenge) : "");
const credentialsOf = (options: unknown): unknown[] =>
  typeof options === "object" && options !== null && "allowCredentials" in options && Array.isArray(options.allowCredentials) ? options.allowCredentials : [];

export function passkeyCalls(rig: Rig) {
  return {
    /**
     * POST /v1/auth/passkey/options: the challenge, the token that carries it, the credentials offered, the answer's
     * shape (its keys), and `held`: whether tramp holds a pending sign-in for the token (read in the database: the
     * answer itself never tells, N4).
     */
    async options(email: string) {
      const o = await rig.call("POST", "/v1/auth/passkey/options", { email });
      const pendingToken = String(o.json["pendingToken"]);
      const hash = createHash("sha256").update(pendingToken).digest("hex");
      const held = ((await rig.db.pool.query(`SELECT 1 FROM pending_sign_in WHERE token_sha256 = $1`, [hash])).rowCount ?? 0) > 0;
      const opts = o.json["options"];
      const shape = typeof opts === "object" && opts !== null ? Object.keys(opts).sort().join(",") : "";
      return { status: o.status, challenge: challengeOf(opts), pendingToken, credentials: credentialsOf(opts), shape, held };
    },
    /** POST /v1/auth/passkey/verify with the browser's answer. */
    verify: (pendingToken: string, response: unknown) => rig.call("POST", "/v1/auth/passkey/verify", { pendingToken, response }),
    /** POST /v1/me/passkeys twice: the options, then the attestation of `key` with its name. */
    async register(token: string, key: SoftPasskey, name: string) {
      const start = await rig.call("POST", "/v1/me/passkeys", {}, token);
      const answer = key.register(challengeOf(start.json["options"]));
      return rig.call("POST", "/v1/me/passkeys", { registrationToken: start.json["registrationToken"], response: answer, name }, token);
    },
  };
}
