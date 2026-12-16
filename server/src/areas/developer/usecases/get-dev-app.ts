import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getApp } from "../adapters/dev-app-store.js";
import { liveTokensOfApp } from "../adapters/dev-token-store.js";
import { viewOf } from "../domain/dev-app.js";
import type { DevAppView } from "../domain/dev-app.js";

/**
 * GET /v1/developer/apps/{appId} (getDevApp): one app's keys and rights, never its secret: the secret hint
 * (`•••• 7Q2c`, DEV-01), and the live tokens with their last use (section 4.2).
 */
export async function getDevApp(ctx: UseCaseContext, appId: string): Promise<DevAppView & { tokensAlive: number; lastUsedAt: string | null }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const app = await getApp(db, session.organisationId, appId);
  if (app === null) throw new ApiFailure("not_found", "not found");
  const live = await liveTokensOfApp(db, session.organisationId, appId, ctx.ports.clock.now());
  return { ...viewOf(app), tokensAlive: live.count, lastUsedAt: live.lastUsedAt };
}
