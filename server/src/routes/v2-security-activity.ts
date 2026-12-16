import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { getActivityEvent } from "../areas/security-activity/get-activity-event.js";
import { listActivity } from "../areas/security-activity/list-activity.js";
import { listActivityKinds } from "../areas/security-activity/list-activity-kinds.js";
import { registerActivityScope } from "../areas/security-activity/scope.js";

/**
 * Lane svc-security-activity: the Activity log of security-roles.md (SEC-22, SEC-24, SEC-26). Thin: server-core has
 * checked the session, the scope of {eventId} (areas/security-activity/scope.ts) and the `read_activity` right; the
 * use cases check the filters at the boundary and filter every read on the caller's organisation and entities.
 */
export default function routes(r: RouteRegistrar): void {
  registerActivityScope();
  r.serve("GET /v1/activity", async (request) => listActivity(ctxOf(request), request.query));
  r.serve("GET /v1/activity/kinds", async (request) => listActivityKinds(ctxOf(request)));
  r.serve("GET /v1/activity/{eventId}", async (request) => {
    const params = request.params;
    const eventId = typeof params === "object" && params !== null && "eventId" in params && typeof params.eventId === "string" ? params.eventId : "";
    return getActivityEvent(ctxOf(request), eventId);
  });
}
