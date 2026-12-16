import type { V2 } from "@tramp/contracts";
import type { ReportDefinition } from "./definition.js";

/**
 * Built-in dashboards and templates (REP-05, `[proposed]` lists). They are defined in code, never stored: a new
 * organisation sees them with real numbers on first open, and nobody can rename or delete them (REP-02).
 * Their ids follow the record pattern so a path id reaches the same routes as a stored one.
 */
const SPEND_THIS_MONTH = "dsh_builtinspend01";
const CREATED = "2026-01-01T00:00:00+01:00";

function def(d: Partial<ReportDefinition> & Pick<ReportDefinition, "dataset" | "measures">): ReportDefinition {
  return { groupBy: [], timeGrain: null, filters: [], dateFilters: [], sort: null, limit: 50, chart: "bar", ...d };
}

/** The current-month date filter of a built-in report, from the service clock's today. */
function thisMonth(field: string, today: string): ReportDefinition["dateFilters"] {
  const from = `${today.slice(0, 7)}-01`;
  return [{ field, from, to: today, primary: true }];
}

export interface BuiltInDashboard {
  dashboard: V2.Dashboard;
  reports: V2.Report[];
}

/** The built-in dashboards of an organisation for today (the date filters follow the service clock). */
export function builtInDashboards(organisationId: string, today: string): BuiltInDashboard[] {
  const report = (id: string, title: string, definition: ReportDefinition): V2.Report => ({
    id, organisationId, dashboardId: SPEND_THIS_MONTH, title, definition, origin: "template", createdBy: "per_tramp0builtin", createdAt: CREATED, updatedAt: CREATED, version: 0,
  });
  const reports = [
    report("rpt_builtinspend01a", "Spend by entity", def({ dataset: "spending", measures: ["sum_amount", "count"], groupBy: ["entity"], dateFilters: thisMonth("movement_date", today) })),
    report("rpt_builtinspend01b", "Top suppliers", def({ dataset: "spending", measures: ["sum_amount"], groupBy: ["supplier"], limit: 10, dateFilters: thisMonth("movement_date", today) })),
    report("rpt_builtinspend01c", "Bills by stage", def({ dataset: "bills", measures: ["sum_amount", "count"], groupBy: ["stage"], chart: "pie" })),
  ];
  const layout = reports.map((r, i) => ({ reportId: r.id, x: (i % 2) * 6, y: Math.floor(i / 2) * 4, w: 6, h: 4 }));
  return [
    {
      dashboard: { id: SPEND_THIS_MONTH, organisationId, name: "Spend this month", kind: "built_in", builtInKey: "spend_this_month", ownerPersonId: null, layout, createdAt: CREATED, updatedAt: CREATED, version: 0 },
      reports,
    },
  ];
}

export function isBuiltInDashboardId(id: string): boolean {
  return id === SPEND_THIS_MONTH;
}

export function isBuiltInReportId(id: string): boolean {
  return id.startsWith("rpt_builtinspend01");
}

/** The report templates offered in an empty dashboard (REP-05, `[proposed]` list). */
export function reportTemplates(): Array<{ key: string; title: string; definition: ReportDefinition }> {
  return [
    { key: "spend_by_entity", title: "Spend by entity", definition: def({ dataset: "spending", measures: ["sum_amount"], groupBy: ["entity"] }) },
    { key: "spend_by_supplier", title: "Spend by supplier", definition: def({ dataset: "spending", measures: ["sum_amount", "count"], groupBy: ["supplier"], limit: 20 }) },
    { key: "spend_by_month", title: "Spend by month", definition: def({ dataset: "spending", measures: ["sum_amount"], timeGrain: "month", chart: "line" }) },
    { key: "bills_by_stage", title: "Bills by stage", definition: def({ dataset: "bills", measures: ["sum_amount", "count"], groupBy: ["stage"] }) },
    { key: "payments_by_supplier", title: "Payments by supplier", definition: def({ dataset: "payments", measures: ["sum_amount"], groupBy: ["supplier"] }) },
  ];
}
