import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getApp, saveApp } from "../adapters/dev-app-store.js";
import { isAppState, nextState, viewOf } from "../domain/dev-app.js";
import type { DevAppView } from "../domain/dev-app.js";

/**
 * POST /v1/developer/apps/{appId}/decision (decideDevApp, DEV-10): an admin approves or refuses an app waiting for
 * approval. Approving one's OWN app needs a second admin, except in lone mode (spine 4: "You approve alone").
 */
export async function decideDevApp(ctx: UseCaseContext, appId: string, decision: "approve" | "refuse"): Promise<DevAppView> {
  const session = sessionOf(ctx);
  const now = ctx.ports.clock.now();
  return withTransaction(dbOf(ctx), async (client) => {
    const app = await getApp(client, session.organisationId, appId, true);
    if (app === null) throw new ApiFailure("not_found", "not found");
    const to = isAppState(app.state) ? nextState(app.state, decision) : null;
    if (to === null) throw new ApiFailure("conflict", `an app in state ${app.state ?? "unknown"} cannot be ${decision === "approve" ? "approved" : "refused"}`);
    if (decision === "approve" && app.createdBy === session.personId && !session.loneMode) {
      throw new ApiFailure("not_allowed", "another admin approves an app you made (lone mode lets you approve alone)");
    }
    const saved = await saveApp(client, {
      ...app,
      state: to,
      approvedBy: decision === "approve" ? session.personId : app.approvedBy,
      approvedAt: decision === "approve" ? now : app.approvedAt,
    });
    return viewOf(saved);
  });
}
