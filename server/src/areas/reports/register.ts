import type pg from "pg";
import { registerRolePolicy } from "../../core/access.js";
import { registerScopeResolver } from "../../ports/index.js";
import type { ScopeResolver, Session } from "../../ports/index.js";
import { isBuiltInDashboardId, isBuiltInReportId } from "./builtins.js";
import { isBuiltInViewId } from "./views.js";
import { requireStore, sqlOf } from "./db.js";
import type { ReportStore } from "./db.js";
import { reportsPolicy } from "./policy.js";
import { seeDashboard, seeReport } from "./visibility.js";

/**
 * The seams this part plugs into (docs/CONTRACT-V2.md "Seams"), registered ONCE per process: this module is
 * imported by server/src/routes/v2-reports.ts and the module cache keeps it single, whatever number of apps a
 * process builds (a second registration of one path name is refused by the core).
 */
function poolOf(db: unknown): pg.Pool {
  const pool = (db as { pool?: pg.Pool } | null)?.pool;
  if (pool === undefined) throw new Error("reports scope resolver: the core gave no database pool");
  return pool;
}

/** A resolver never needs the clock: a built-in id is decided by its id alone. */
const ANY_DAY = "2026-01-01";

const dashboardInScope: ScopeResolver = async ({ id, session, db }) =>
  isBuiltInDashboardId(id) || (await seeDashboard(poolOf(db), session, ANY_DAY, id)) !== null;

const reportInScope: ScopeResolver = async ({ id, session, db }) =>
  isBuiltInReportId(id) || (await seeReport(poolOf(db), session, ANY_DAY, id)) !== null;

/**
 * Every resolver is registered for the id prefixes of this part's own records (docs/CORE-SEAMS-V2.md: the core keys
 * resolvers by path name AND id prefix), so {appId}, {exportId} and {shareId}, also used by v2-developer, v2-sync and
 * v2-bills-portal for their own records, never collide. An id of another prefix reaches the other part's resolver.
 */
function tryRegister(name: string, prefix: string, resolver: ScopeResolver): void {
  registerScopeResolver(name, resolver, { prefixes: [prefix] });
}

/** A record of a store with no table yet: 501 naming the store, never a 404 that hides the gap. */
function storeRecord(store: ReportStore, where: (session: Session) => { text: string; values: unknown[] }): ScopeResolver {
  return async ({ id, session, db }) => {
    const pool = poolOf(db);
    await requireStore(pool, store);
    const w = where(session);
    const rows = await sqlOf(pool)<{ one: number }>(`SELECT 1 AS one FROM ${store} WHERE id = $1 AND ${w.text}`, [id, ...w.values]);
    return rows.length > 0;
  };
}

const inOrganisation = (s: Session) => ({ text: "organisation_id = $2", values: [s.organisationId] });

let done = false;
export function registerReportsSeams(): void {
  if (done) return;
  done = true;
  registerRolePolicy(reportsPolicy);
  tryRegister("dashboardId", "dsh", dashboardInScope);
  tryRegister("reportId", "rpt", reportInScope);
  tryRegister("shareId", "shr", storeRecord("share", (s) => ({ text: "organisation_id = $2 AND (shared_by = $3 OR recipient_person_id = $3)", values: [s.organisationId, s.personId] })));
  tryRegister("exportId", "sxp", storeRecord("scheduled_export", inOrganisation));
  tryRegister("targetId", "xtg", storeRecord("export_target", inOrganisation));
  const ownView = storeRecord("saved_view", (s) => ({ text: "organisation_id = $2 AND owner_person_id = $3", values: [s.organisationId, s.personId] }));
  tryRegister("viewId", "svw", async (input) => isBuiltInViewId(input.id) || ownView(input));
  tryRegister("insightId", "ins", storeRecord("insight", inOrganisation));
  tryRegister("appId", "swa", storeRecord("software_app", inOrganisation));
  tryRegister("credentialId", "whc", storeRecord("warehouse_credential", inOrganisation));
}

registerReportsSeams();
