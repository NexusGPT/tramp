import { z } from "zod";

/**
 * The token request (POST /v1/oauth/token, section 6.1): OAuth 2.0 field names, sent as JSON. The client may name
 * itself in the body (client_id, client_secret) or with HTTP Basic; the body wins when both are present.
 * Errors follow DEV-13: tramp's one error body, the OAuth error name first in `message`.
 */
export const TokenRequestBody = z
  .object({
    grant_type: z.enum(["client_credentials", "refresh_token", "authorization_code", "urn:ietf:params:oauth:grant-type:jwt-bearer"]),
    client_id: z.string().min(1).max(200).optional(),
    client_secret: z.string().min(1).max(400).optional(),
    scope: z.string().max(4000).optional(),
    refresh_token: z.string().min(1).max(400).optional(),
    code: z.string().min(1).max(400).optional(),
    redirect_uri: z.string().max(2000).optional(),
    code_verifier: z.string().max(200).optional(),
    assertion: z.string().max(8000).optional(),
  })
  .strict();
export type TokenRequestBody = z.infer<typeof TokenRequestBody>;

export const RevokeRequestBody = z
  .object({
    token: z.string().min(1).max(400),
    token_type_hint: z.enum(["access_token", "refresh_token"]).optional(),
    client_id: z.string().min(1).max(200).optional(),
    client_secret: z.string().min(1).max(400).optional(),
  })
  .strict();
export type RevokeRequestBody = z.infer<typeof RevokeRequestBody>;

/** The client named by the body, else by an `Authorization: Basic` header, else null. */
export function clientOf(body: { client_id?: string | undefined; client_secret?: string | undefined }, authorization: string | undefined): { id: string; secret: string | null } | null {
  if (body.client_id) return { id: body.client_id, secret: body.client_secret ?? null };
  if (!authorization?.startsWith("Basic ")) return null;
  const decoded = Buffer.from(authorization.slice(6).trim(), "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  if (colon <= 0) return null;
  return { id: decodeURIComponent(decoded.slice(0, colon)), secret: decodeURIComponent(decoded.slice(colon + 1)) };
}

/** The scopes a request asks, as a list (`scope` is space-separated), or null when it asks none. */
export function askedScopes(scope: string | undefined): string[] | null {
  if (scope === undefined || scope.trim() === "") return null;
  return [...new Set(scope.trim().split(/\s+/))];
}

/** The answer of a token request (RFC 6749 section 5.1 names). */
export interface TokenAnswer {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  scope: string;
  refresh_token?: string;
  refresh_token_expires_in?: number;
}
