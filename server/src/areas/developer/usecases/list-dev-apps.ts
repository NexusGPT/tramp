import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { listApps } from "../adapters/dev-app-store.js";
import { pageOf } from "../domain/basics.js";
import { APP_STATES } from "../domain/constants.js";
import { viewOf } from "../domain/dev-app.js";
import type { DevAppView } from "../domain/dev-app.js";

/** GET /v1/developer/apps (listDevApps): the organisation's apps, by id, with an optional state filter (section 4.1). */
export async function listDevApps(ctx: UseCaseContext, query: unknown): Promise<{ items: DevAppView[]; next: string | null }> {
  const session = sessionOf(ctx);
  const page = pageOf(query);
  const raw = (query ?? {}) as { state?: unknown };
  const state = typeof raw.state === "string" ? raw.state : null;
  if (state !== null && !(APP_STATES as readonly string[]).includes(state)) {
    throw new ApiFailure("invalid", `unknown state ${state}`, { fields: [{ path: "/state", problem: `one of ${APP_STATES.join(", ")}` }] });
  }
  const rows = await listApps(dbOf(ctx).pool, session.organisationId, { state, after: page.after, pageSize: page.pageSize });
  const items = rows.map(viewOf);
  return { items, next: items.length === page.pageSize ? (items[items.length - 1]?.id ?? null) : null };
}
