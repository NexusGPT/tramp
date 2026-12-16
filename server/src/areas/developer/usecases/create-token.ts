import type { V2 } from "@tramp/contracts";
import { dbOf, loadSession, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { tableExists } from "../adapters/auth-code-store.js";
import { getAppByClientId } from "../adapters/dev-app-store.js";
import { insertToken } from "../adapters/dev-token-store.js";
import { addSeconds, newV2Id } from "../domain/basics.js";
import { DEV_CLIENT_TOKEN_SECONDS, TOKEN_PREFIX } from "../domain/constants.js";
import { narrowScopes } from "../domain/scopes.js";
import { matchesHash, newTokenValue, sha256 } from "../domain/secrets.js";
import { askedScopes, clientOf } from "../domain/token-request.js";
import type { TokenAnswer, TokenRequestBody } from "../domain/token-request.js";
import { exchangeAuthCode } from "./exchange-auth-code.js";
import { refreshGrant } from "./refresh-token-grant.js";

const fail = (oauthError: string, why: string, code: "invalid" | "signed_out" | "not_allowed" = "invalid") => new ApiFailure(code, `${oauthError}: ${why}`);

/** The app named and proven by its client id and secret (a wrong pair answers 401 `signed_out`, DEV-13). */
async function provenApp(ctx: UseCaseContext, body: TokenRequestBody, authorization: string | undefined): Promise<V2.DevApp> {
  const client = clientOf(body, authorization);
  if (client === null || client.secret === null) throw fail("invalid_client", "send client_id and client_secret", "signed_out");
  const app = await getAppByClientId(dbOf(ctx).pool, client.id);
  if (app === null || !matchesHash(client.secret, app.secretSha256)) throw fail("invalid_client", "unknown client or wrong secret", "signed_out");
  return app;
}

/**
 * POST /v1/oauth/token (createToken, DEV-07, DEV-12). Client credentials: a 10-day access token, no refresh token,
 * acting as the app's creator and never doing more than the creator's role allows. Refresh: refresh-token-grant.ts.
 * Authorization code: exchange-auth-code.ts, once the `auth_code` table exists; until then, and for the JWT-bearer
 * grant (`trusted_issuer` store), 501 not_built naming the store (lead's rule of 15 Dec for store-less routes).
 */
export async function createToken(ctx: UseCaseContext, body: TokenRequestBody, authorization: string | undefined): Promise<TokenAnswer> {
  if (body.grant_type === "authorization_code" && !(await tableExists(dbOf(ctx).pool, "auth_code"))) {
    throw new ApiFailure("not_built", "the authorization-code grant needs the auth_code store, which has no table yet");
  }
  if (body.grant_type === "urn:ietf:params:oauth:grant-type:jwt-bearer") {
    throw new ApiFailure("not_built", "the JWT-bearer grant needs the trusted_issuer store, which has no table yet");
  }
  const app = await provenApp(ctx, body, authorization);
  if (body.grant_type === "refresh_token") return refreshGrant(ctx, app, body.refresh_token);
  if (body.grant_type === "authorization_code") {
    if (!app.grantTypes.includes("authorization_code")) throw fail("unauthorized_client", "this app may not use person sign-in");
    return exchangeAuthCode({ db: dbOf(ctx), clock: ctx.ports.clock }, app, { code: body.code, redirectUri: body.redirect_uri, codeVerifier: body.code_verifier });
  }
  if (!app.grantTypes.includes("client_credentials")) throw fail("unauthorized_client", "this app may not use client credentials");
  if (app.state !== "active") throw fail("unauthorized_client", `the app is ${app.state ?? "unknown"}, not active`, "not_allowed");
  const db = dbOf(ctx);
  // A token of a removed person answers signed_out at once (section 7.5): the creator must still hold a session.
  if ((await loadSession(db, app.createdBy)) === null) throw fail("invalid_client", "the app's maker is no longer active", "signed_out");
  const { scopes, outside } = narrowScopes(app.scopes, askedScopes(body.scope));
  if (outside.length > 0) throw fail("invalid_scope", `the app holds no ${outside.join(", ")}`);
  const now = ctx.ports.clock.now();
  const value = newTokenValue(TOKEN_PREFIX.orgToken);
  await withTransaction(db, async (client) =>
    insertToken(client, {
      id: newV2Id("dtk"), organisationId: app.organisationId, appId: app.id, agentId: null, linkId: null, actsAs: app.createdBy,
      kind: "access", prefix: TOKEN_PREFIX.orgToken, tokenSha256: sha256(value), scopes, readOnly: false, parentRefreshId: null,
      expiresAt: addSeconds(now, DEV_CLIENT_TOKEN_SECONDS), revokedAt: null, lastUsedAt: null,
    }),
  );
  return { access_token: value, token_type: "Bearer", expires_in: DEV_CLIENT_TOKEN_SECONDS, scope: scopes.join(" ") };
}
