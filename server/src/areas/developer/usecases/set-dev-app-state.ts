import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getApp, saveApp } from "../adapters/dev-app-store.js";
import { revokeTokensOfApp } from "../adapters/dev-token-store.js";
import { isAppState, nextState, viewOf } from "../domain/dev-app.js";
import type { DevAppView } from "../domain/dev-app.js";

/**
 * POST /v1/developer/apps/{appId}/state (setDevAppState): pause, activate or terminate (section 4.2). A paused app's
 * tokens answer signed_out while it is paused (the token check reads the app's state); terminating ends every token
 * of the app in the same transaction. A terminated app answers `conflict`.
 */
export async function setDevAppState(ctx: UseCaseContext, appId: string, action: "pause" | "activate" | "terminate"): Promise<DevAppView> {
  const session = sessionOf(ctx);
  const now = ctx.ports.clock.now();
  return withTransaction(dbOf(ctx), async (client) => {
    const app = await getApp(client, session.organisationId, appId, true);
    if (app === null) throw new ApiFailure("not_found", "not found");
    const to = isAppState(app.state) ? nextState(app.state, action) : null;
    if (to === null) throw new ApiFailure("conflict", `an app in state ${app.state ?? "unknown"} cannot ${action}`);
    const saved = await saveApp(client, { ...app, state: to });
    if (to === "terminated") await revokeTokensOfApp(client, session.organisationId, appId, now);
    return viewOf(saved);
  });
}
