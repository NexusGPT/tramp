import type { V2 } from "@tramp/contracts";
import type { UseCaseContext } from "../../../ports/index.js";
import { builtInDashboards } from "../builtins.js";
import { hasStore } from "../db.js";
import { dashboardsByIds, dashboardsOwnedBy } from "../stores/dashboards.js";
import { dashboardIdsSharedWith } from "../stores/shares.js";
import { callOf } from "./context.js";

export interface DashboardList {
  builtIn: V2.Dashboard[];
  mine: V2.Dashboard[];
  /** null while the share store has no table: the list says so in `missing`, it never shows an empty list. */
  sharedWithMe: V2.Dashboard[] | null;
  missing: Record<string, string>;
}

/** GET /v1/dashboards (listDashboards): built-in, mine, shared with me (docs/spec/dashboards.md W1). */
export async function listDashboards(ctx: UseCaseContext): Promise<DashboardList> {
  const c = callOf(ctx);
  const mine = await dashboardsOwnedBy(c.sql, c.session.organisationId, c.session.personId);
  const builtIn = builtInDashboards(c.session.organisationId, c.today).map((b) => b.dashboard);
  if (!(await hasStore(c.pool, "share"))) {
    return { builtIn, mine, sharedWithMe: null, missing: { sharedWithMe: "the store 'share' has no table yet (migration owner contract-fix-v2)" } };
  }
  const shared = await dashboardsByIds(c.sql, c.session.organisationId, await dashboardIdsSharedWith(c.pool, c.session.organisationId, c.session.personId));
  return { builtIn, mine, sharedWithMe: shared.filter((d) => d.ownerPersonId !== c.session.personId), missing: {} };
}
