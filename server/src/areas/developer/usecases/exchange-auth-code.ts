import type { V2 } from "@tramp/contracts";
import { createHash } from "node:crypto";
import { loadSession, withTransaction } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import type { Clock } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { lockAuthCode, markAuthCodeUsed } from "../adapters/auth-code-store.js";
import { insertToken } from "../adapters/dev-token-store.js";
import { addSeconds, isPast, newV2Id } from "../domain/basics.js";
import { DEV_REFRESH_TOKEN_DAYS, DEV_USER_TOKEN_SECONDS, TOKEN_PREFIX } from "../domain/constants.js";
import { newTokenValue, sha256 } from "../domain/secrets.js";
import type { TokenAnswer } from "../domain/token-request.js";

const refusal = (why: string) => new ApiFailure("invalid", `invalid_grant: ${why}`);
const s256 = (verifier: string) => createHash("sha256").update(verifier, "utf8").digest("base64url");

/**
 * The authorization-code grant (DEV-08): a code works ONCE, for 5 minutes, for the app and the exact redirect address
 * it was made for. The code row is locked and marked used in the token request's own transaction (like `tap_token`),
 * so two simultaneous exchanges of one code make one token pair. A code used twice or after 5 minutes answers
 * `invalid`. PKCE (S256) is checked when the consent carried a challenge.
 */
export async function exchangeAuthCode(deps: { db: CoreDatabase; clock: Clock }, app: V2.DevApp, input: { code?: string | undefined; redirectUri?: string | undefined; codeVerifier?: string | undefined }): Promise<TokenAnswer> {
  if (!input.code || !input.redirectUri) throw refusal("send code and redirect_uri");
  const now = deps.clock.now();
  return withTransaction(deps.db, async (client) => {
    const row = await lockAuthCode(client, sha256(input.code as string));
    if (row === null || row.appId !== app.id) throw refusal("unknown code");
    if (row.usedAt !== null) throw refusal("this code was already used");
    if (isPast(row.expiresAt, now)) throw refusal("this code has ended (5 minutes)");
    if (row.redirectUri !== input.redirectUri) throw refusal("redirect_uri differs from the consent's");
    if (row.pkceChallenge !== null && (!input.codeVerifier || s256(input.codeVerifier) !== row.pkceChallenge)) throw refusal("code_verifier does not match");
    if ((await loadSession(deps.db, row.personId)) === null) throw refusal("the person is no longer active");
    await markAuthCodeUsed(client, row.codeSha256, now);
    const readOnly = row.access === "read_only";
    const base = { organisationId: row.organisationId, appId: app.id, agentId: null, linkId: null, actsAs: row.personId, scopes: row.scopes, readOnly, revokedAt: null, lastUsedAt: null };
    const refreshValue = newTokenValue(TOKEN_PREFIX.refresh);
    const accessValue = newTokenValue(TOKEN_PREFIX.userToken);
    const refreshId = newV2Id("dtk");
    await insertToken(client, { ...base, id: refreshId, kind: "refresh", prefix: TOKEN_PREFIX.refresh, tokenSha256: sha256(refreshValue), parentRefreshId: null, expiresAt: addSeconds(now, DEV_REFRESH_TOKEN_DAYS * 86_400) });
    await insertToken(client, { ...base, id: newV2Id("dtk"), kind: "access", prefix: TOKEN_PREFIX.userToken, tokenSha256: sha256(accessValue), parentRefreshId: refreshId, expiresAt: addSeconds(now, DEV_USER_TOKEN_SECONDS) });
    return { access_token: accessValue, token_type: "Bearer", expires_in: DEV_USER_TOKEN_SECONDS, scope: row.scopes.join(" "), refresh_token: refreshValue, refresh_token_expires_in: DEV_REFRESH_TOKEN_DAYS * 86_400 };
  });
}
