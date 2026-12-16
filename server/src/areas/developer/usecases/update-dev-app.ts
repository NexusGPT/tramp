import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getApp, saveApp } from "../adapters/dev-app-store.js";
import { appProblems, viewOf } from "../domain/dev-app.js";
import type { DevAppView, UpdateDevAppBody } from "../domain/dev-app.js";
import type { z } from "zod";

/**
 * PATCH /v1/developer/apps/{appId} (updateDevApp): name, scopes, redirect addresses (section 4.2). An added scope sends
 * an organisation-wide app back to `waiting_approval`; a terminated app changes no more (`conflict`).
 */
export async function updateDevApp(ctx: UseCaseContext, appId: string, body: z.infer<typeof UpdateDevAppBody>): Promise<DevAppView> {
  const session = sessionOf(ctx);
  return withTransaction(dbOf(ctx), async (client) => {
    const app = await getApp(client, session.organisationId, appId, true);
    if (app === null) throw new ApiFailure("not_found", "not found");
    if (app.state === "terminated") throw new ApiFailure("conflict", "a terminated app changes no more");
    const scopes = body.scopes ? [...new Set(body.scopes)].sort() : app.scopes;
    const redirectUris = body.redirectUris ? [...new Set(body.redirectUris)] : (app.redirectUris ?? []);
    const problems = appProblems({ scopes, redirectUris, grantTypes: app.grantTypes });
    if (problems.length > 0) throw new ApiFailure("invalid", "the app does not hold", { fields: problems });
    const added = scopes.filter((s) => !app.scopes.includes(s));
    const backToApproval = added.length > 0 && app.reach === "organisation" && app.state === "active";
    const saved = await saveApp(client, {
      ...app,
      name: body.name ?? app.name,
      scopes,
      redirectUris: redirectUris.length > 0 ? redirectUris : null,
      state: backToApproval ? "waiting_approval" : app.state,
      approvedBy: backToApproval ? null : app.approvedBy,
      approvedAt: backToApproval ? null : app.approvedAt,
    });
    return viewOf(saved);
  });
}
