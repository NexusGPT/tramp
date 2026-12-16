import { z } from "zod";
import { ctxOf, dbOf, sessionOf } from "../../../core/index.js";
import type { RouteRegistrar } from "../../../ports/index.js";
import { parseOr400 } from "../domain/basics.js";
import { RevokeRequestBody, TokenRequestBody } from "../domain/token-request.js";
import { createToken } from "../usecases/create-token.js";
import { giveConsent } from "../usecases/give-consent.js";
import { openConsent } from "../usecases/open-consent.js";
import { revokeToken } from "../usecases/revoke-token.js";
import { whenTables, withStatus } from "./gate.js";

const GiveConsentBody = z
  .object({
    client_id: z.string().min(1).max(200),
    redirect_uri: z.string().min(1).max(2000),
    scopes: z.array(z.string()).min(1),
    access: z.enum(["full", "read_only"]).default("full"),
    state: z.string().max(500),
    code_challenge: z.string().max(200).optional(),
  })
  .strict();

const authorizationOf = (h: unknown): string | undefined => (typeof h === "string" ? h : undefined);

/** Section 6.1: token and consent (DEV-07, DEV-08, DEV-11, DEV-29, DEV-32). */
export function serveOauth(r: RouteRegistrar): void {
  r.serve("GET /v1/oauth/authorize", async (req) => openConsent(dbOf(ctxOf(req)).pool, sessionOf(ctxOf(req)), (req.query ?? {}) as Record<string, unknown>));
  r.serve(
    "POST /v1/oauth/authorize",
    whenTables(["auth_code"], async (req) => {
      const ctx = ctxOf(req);
      const b = parseOr400(GiveConsentBody, req.body);
      return giveConsent({ db: dbOf(ctx).pool, clock: ctx.ports.clock }, sessionOf(ctx), {
        clientId: b.client_id, redirectUri: b.redirect_uri, scopes: b.scopes, access: b.access, state: b.state, codeChallenge: b.code_challenge ?? null,
      });
    }),
  );
  r.serve("POST /v1/oauth/token", withStatus(201, async (req) => createToken(ctxOf(req), parseOr400(TokenRequestBody, req.body), authorizationOf(req.headers.authorization))));
  r.serve("POST /v1/oauth/revoke", async (req) => revokeToken(ctxOf(req), parseOr400(RevokeRequestBody, req.body), authorizationOf(req.headers.authorization)));
}
