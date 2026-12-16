import type { V2 } from "@tramp/contracts";
import { dbOf, loadSession, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { insertToken, revokeOne, tokenByHash } from "../adapters/dev-token-store.js";
import { addSeconds, isPast, newV2Id } from "../domain/basics.js";
import { DEV_REFRESH_TOKEN_DAYS, DEV_USER_TOKEN_SECONDS, TOKEN_PREFIX } from "../domain/constants.js";
import { newTokenValue, sha256 } from "../domain/secrets.js";
import type { TokenAnswer } from "../domain/token-request.js";

const refusal = (why: string) => new ApiFailure("invalid", `invalid_grant: ${why}`);

/**
 * The refresh grant (DEV-07): a new 1-hour access token for the same person, scopes and read-only choice. The refresh
 * token ROTATES at each use (a stolen refresh token is found at its
 * next use): the presented one is ended and a new one answered, both in one transaction, the row locked so two
 * simultaneous refreshes of one token make one new pair.
 */
export async function refreshGrant(ctx: UseCaseContext, app: V2.DevApp, presented: string | undefined): Promise<TokenAnswer> {
  if (presented === undefined) throw refusal("send refresh_token");
  if (app.state !== "active") throw new ApiFailure("not_allowed", `unauthorized_client: the app is ${app.state ?? "unknown"}, not active`);
  const now = ctx.ports.clock.now();
  const db = dbOf(ctx);
  return withTransaction(db, async (client) => {
    const old = await tokenByHash(client, sha256(presented), true);
    if (old === null || old.kind !== "refresh" || old.appId !== app.id) throw refusal("unknown refresh token");
    if (old.revokedAt !== null || isPast(old.expiresAt, now)) throw refusal("the refresh token has ended");
    if (old.actsAs === null || (await loadSession(db, old.actsAs)) === null) throw refusal("the person of this token is no longer active");
    await revokeOne(client, old.organisationId, old.id, now);
    const refreshValue = newTokenValue(TOKEN_PREFIX.refresh);
    const accessValue = newTokenValue(TOKEN_PREFIX.userToken);
    const base = { organisationId: old.organisationId, appId: app.id, agentId: null, linkId: old.linkId, actsAs: old.actsAs, scopes: old.scopes, readOnly: old.readOnly, revokedAt: null, lastUsedAt: null };
    const refreshId = newV2Id("dtk");
    await insertToken(client, { ...base, id: refreshId, kind: "refresh", prefix: TOKEN_PREFIX.refresh, tokenSha256: sha256(refreshValue), parentRefreshId: null, expiresAt: addSeconds(now, DEV_REFRESH_TOKEN_DAYS * 86_400) });
    await insertToken(client, { ...base, id: newV2Id("dtk"), kind: "access", prefix: TOKEN_PREFIX.userToken, tokenSha256: sha256(accessValue), parentRefreshId: refreshId, expiresAt: addSeconds(now, DEV_USER_TOKEN_SECONDS) });
    return {
      access_token: accessValue, token_type: "Bearer", expires_in: DEV_USER_TOKEN_SECONDS, scope: old.scopes.join(" "),
      refresh_token: refreshValue, refresh_token_expires_in: DEV_REFRESH_TOKEN_DAYS * 86_400,
    };
  });
}
