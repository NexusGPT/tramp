import { ctxOf } from "../../../core/index.js";
import { tokenCallOf } from "../../../core/token-auth.js";
import type { RouteRegistrar } from "../../../ports/index.js";
import { parseOr400 } from "../domain/basics.js";
import { SetAiAccessBody } from "../domain/ai-access.js";
import { getAiAccess } from "../usecases/get-ai-access.js";
import { getTask } from "../usecases/get-task.js";
import { postAiUsage, PostAiUsageBody } from "../usecases/post-ai-usage.js";
import { setAiAccess } from "../usecases/set-ai-access.js";
import { saveListing, SaveListingBody } from "../usecases/save-listing.js";
import { suggestApp, SuggestAppBody } from "../usecases/suggest-app.js";
import { whenTables } from "./gate.js";

/** Sections 6.2, 6.4 and 6.6: AI access per role (DEV-33), a task's state (DEV-16), suggestions (DEV-47), the listing (DEV-46). */
export function serveDirectory(r: RouteRegistrar): void {
  r.serve("GET /v1/developer/ai-access", whenTables(["role"], async (q) => getAiAccess(ctxOf(q))));
  r.serve("PUT /v1/developer/ai-access", whenTables(["role"], async (q) => setAiAccess(ctxOf(q), parseOr400(SetAiAccessBody, q.body))));
  r.serve("POST /v1/ai-usage/unified", whenTables(["ai_usage"], async (q) => postAiUsage(ctxOf(q), tokenCallOf(q)?.actor?.tokenId ?? null, parseOr400(PostAiUsageBody, q.body))));
  r.serve("GET /v1/tasks/{taskId}", whenTables(["dev_task"], async (q) => getTask(ctxOf(q), (q.params as { taskId: string }).taskId)));
  r.serve("POST /v1/apps/suggestions", whenTables(["app_suggestion"], async (q) => suggestApp(ctxOf(q), parseOr400(SuggestAppBody, q.body))));
  r.serve("PUT /v1/developer/apps/{appId}/listing", whenTables(["app_listing"], async (q) => saveListing(ctxOf(q), (q.params as { appId: string }).appId, parseOr400(SaveListingBody, q.body))));
}
