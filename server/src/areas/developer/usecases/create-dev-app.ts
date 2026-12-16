import type { V2 } from "@tramp/contracts";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { insertApp } from "../adapters/dev-app-store.js";
import { newV2Id } from "../domain/basics.js";
import { appProblems, viewOf } from "../domain/dev-app.js";
import type { CreateDevAppBody, DevAppView } from "../domain/dev-app.js";
import { matchesHash, newClientId, newClientSecret, secretHint, sha256 } from "../domain/secrets.js";

/**
 * POST /v1/developer/apps (DEV-01). An admin creates an app; tramp makes a client id and a client secret, answers the
 * secret ONCE and stores only its SHA-256 and its last 4 characters. The route's right (`manage_developer`) is the
 * admin's, so the maker is an admin and the app starts `active` (journey DEV J1 step 2: "Marc is admin, so his own
 * app needs no second admin"). The person comes from the session, never from the body.
 */
export async function createDevApp(ctx: UseCaseContext, body: CreateDevAppBody): Promise<DevAppView & { clientSecret: string }> {
  const session = sessionOf(ctx);
  const problems = appProblems(body);
  if (problems.length > 0) throw new ApiFailure("invalid", "the app does not hold", { fields: problems });
  const now = ctx.ports.clock.now();
  const clientSecret = newClientSecret();
  const app: V2.DevApp = {
    id: newV2Id("dap"),
    organisationId: session.organisationId,
    builtin: null,
    name: body.name,
    createdBy: session.personId,
    reach: body.reach,
    grantTypes: [...new Set(body.grantTypes)],
    scopes: [...new Set(body.scopes)].sort(),
    redirectUris: body.redirectUris.length > 0 ? [...new Set(body.redirectUris)] : null,
    clientId: newClientId(),
    secretSha256: sha256(clientSecret),
    secretHint: secretHint(clientSecret),
    state: "active",
    approvedBy: session.personId,
    approvedAt: now,
    termsAcceptedAt: now,
    productionApplication: null,
  };
  const stored = await insertApp(dbOf(ctx).pool, app);
  // The answer carries the secret once; the stored row holds only its hash (checked here, so a mapping slip fails loud).
  if (!matchesHash(clientSecret, stored.secretSha256)) throw new ApiFailure("internal", "createDevApp: the stored hash does not match the issued secret");
  return { ...viewOf(stored), clientSecret };
}
