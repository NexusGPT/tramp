import { ctxOf, dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { RouteHandler, RouteRegistrar } from "../../../ports/index.js";
import { appInOrganisation } from "../adapters/dev-app-store.js";
import { notBuiltBecause } from "./gate.js";

const store = (name: string) => `needs the ${name} store (no table in 0003, no record in the area file's section 5)`;

/**
 * The routes of this part that wait for a store, a setting or a core seam (lead's rule of 15 Dec): each answers 501
 * not_built naming what it waits for, never an empty list or a 404. Grouped by what unblocks them (handoff).
 */
const WAITING: ReadonlyArray<readonly [key: string, operationId: string, why: string]> = [
  ["POST /v1/developer/apps/{appId}/production", "applyProduction", "needs the sandbox copy setting of DEV-02 (a production copy has no application to make)"],
  ["GET /v1/apps", "listListedApps", "needs the directory file directory/apps.json of the release (DEV-45)"],
];

/** An app route answers not found for an app outside the caller's organisation before its 501 (own check, beside the core's resolver). */
const ownAppFirst = (waiting: RouteHandler): RouteHandler => async (req, reply) => {
  const ctx = ctxOf(req);
  const appId = (req.params as { appId: string }).appId;
  if (!(await appInOrganisation(dbOf(ctx).pool, sessionOf(ctx).organisationId, appId))) throw new ApiFailure("not_found", "not found");
  return waiting(req, reply);
};

export function servePending(r: RouteRegistrar): void {
  for (const [key, operationId, why] of WAITING) {
    const waiting = notBuiltBecause(operationId, why);
    r.serve(key, key.includes("{appId}") ? ownAppFirst(waiting) : waiting);
  }
  // DEV-03: this service holds no sandbox setting, so it is a production copy, where the demo actions do not exist.
  r.serve("POST /v1/sandbox/actions", async () => {
    throw new ApiFailure("not_found", "no sandbox actions in a production copy");
  });
}
