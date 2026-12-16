import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getApp, saveApp } from "../adapters/dev-app-store.js";
import { newClientSecret, secretHint, sha256 } from "../domain/secrets.js";

/**
 * POST /v1/developer/apps/{appId}/secret (rotateDevAppSecret): a new client secret, answered once; the old one stops
 * at once (its hash is replaced in the same write). Live tokens stay until "Revoke all tokens" (section 4.2).
 */
export async function rotateDevAppSecret(ctx: UseCaseContext, appId: string): Promise<{ id: string; clientSecret: string; secretHint: string }> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (client) => {
    const app = await getApp(client, session.organisationId, appId, true);
    if (app === null) throw new ApiFailure("not_found", "not found");
    if (app.state === "terminated") throw new ApiFailure("conflict", "a terminated app has no secret to rotate");
    const clientSecret = newClientSecret();
    const saved = await saveApp(client, { ...app, secretSha256: sha256(clientSecret), secretHint: secretHint(clientSecret) });
    return { id: saved.id, clientSecret, secretHint: saved.secretHint };
  });
}
