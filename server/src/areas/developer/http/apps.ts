import { ctxOf } from "../../../core/index.js";
import type { RouteRegistrar } from "../../../ports/index.js";
import { parseOr400 } from "../domain/basics.js";
import { CreateDevAppBody, DecideDevAppBody, SetDevAppStateBody, UpdateDevAppBody } from "../domain/dev-app.js";
import { createDevApp } from "../usecases/create-dev-app.js";
import { decideDevApp } from "../usecases/decide-dev-app.js";
import { getDevApp } from "../usecases/get-dev-app.js";
import { listDevApps } from "../usecases/list-dev-apps.js";
import { rotateDevAppSecret } from "../usecases/rotate-dev-app-secret.js";
import { setDevAppState } from "../usecases/set-dev-app-state.js";
import { updateDevApp } from "../usecases/update-dev-app.js";
import { withStatus } from "./gate.js";

const appIdOf = (params: unknown): string => (params as { appId: string }).appId;

/** Section 6.2, the routes on `dev_app` (DEV-01, DEV-10, section 4.2). The core has checked session, scope and right. */
export function serveApps(r: RouteRegistrar): void {
  r.serve("GET /v1/developer/apps", async (req) => listDevApps(ctxOf(req), req.query));
  r.serve("POST /v1/developer/apps", withStatus(201, async (req) => createDevApp(ctxOf(req), parseOr400(CreateDevAppBody, req.body))));
  r.serve("GET /v1/developer/apps/{appId}", async (req) => getDevApp(ctxOf(req), appIdOf(req.params)));
  r.serve("PATCH /v1/developer/apps/{appId}", async (req) => updateDevApp(ctxOf(req), appIdOf(req.params), parseOr400(UpdateDevAppBody, req.body)));
  r.serve("POST /v1/developer/apps/{appId}/decision", async (req) =>
    decideDevApp(ctxOf(req), appIdOf(req.params), parseOr400(DecideDevAppBody, req.body).decision),
  );
  r.serve("POST /v1/developer/apps/{appId}/state", async (req) =>
    setDevAppState(ctxOf(req), appIdOf(req.params), parseOr400(SetDevAppStateBody, req.body).state),
  );
  r.serve("POST /v1/developer/apps/{appId}/secret", async (req) => rotateDevAppSecret(ctxOf(req), appIdOf(req.params)));
}
