import { dbOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getAppByClientId } from "../adapters/dev-app-store.js";
import { revokeTokenAndChildren, tokenByHash } from "../adapters/dev-token-store.js";
import { matchesHash, sha256 } from "../domain/secrets.js";
import { clientOf } from "../domain/token-request.js";
import type { RevokeRequestBody } from "../domain/token-request.js";

/**
 * POST /v1/oauth/revoke (revokeToken, DEV-11): ends an access token, or a refresh token and every access token it made.
 * The client proves itself (id and secret) and may revoke only its own app's tokens. As RFC 7009 says, an unknown or
 * already ended token answers `{}` too: the answer tells a caller nothing about tokens that are not theirs.
 */
export async function revokeToken(ctx: UseCaseContext, body: RevokeRequestBody, authorization: string | undefined): Promise<Record<string, never>> {
  const client = clientOf(body, authorization);
  if (client === null || client.secret === null) throw new ApiFailure("invalid", "invalid_client: send client_id and client_secret");
  const db = dbOf(ctx);
  const app = await getAppByClientId(db.pool, client.id);
  if (app === null || !matchesHash(client.secret, app.secretSha256)) throw new ApiFailure("invalid", "invalid_client: unknown client or wrong secret");
  const now = ctx.ports.clock.now();
  await withTransaction(db, async (tx) => {
    const token = await tokenByHash(tx, sha256(body.token), true);
    if (token === null || token.appId !== app.id) return;
    await revokeTokenAndChildren(tx, token.organisationId, token.id, now);
  });
  return {};
}

