import { reportTemplates } from "../builtins.js";
import { DATASETS } from "../catalogue/datasets.js";
import { AMOUNT_FIELD } from "../catalogue/types.js";
import { REPORT_MAX_GROUPINGS, REPORT_MAX_GROUPS_SHOWN, REPORT_MAX_MEASURES } from "../constants.js";
import type { ReportDefinition } from "../definition.js";

export interface Catalogue {
  datasets: Array<{
    key: string;
    label: string;
    measures: Array<{ key: string; label: string; money: boolean }>;
    dimensions: Array<{ key: string; label: string }>;
    dateFields: Array<{ key: string; label: string }>;
    charts: readonly string[];
    amountFilter: string;
  }>;
  limits: { measures: number; groupings: number; groupsShown: number };
}

/**
 * GET /v1/reports/catalogue (getReportCatalogue, REP-07): one catalogue of datasets with their measures, groupings
 * and date fields. A dataset of an area not yet built is ABSENT (never listed empty).
 */
export function getReportCatalogue(): Catalogue {
  return {
    datasets: Object.values(DATASETS).map((d) => ({
      key: d.key,
      label: d.label,
      measures: d.measures.map((m) => ({ key: m.key, label: m.label, money: m.money })),
      dimensions: d.dimensions.map((x) => ({ key: x.key, label: x.label })),
      dateFields: d.dates.map((x) => ({ key: x.key, label: x.label })),
      charts: d.charts,
      amountFilter: AMOUNT_FIELD,
    })),
    limits: { measures: REPORT_MAX_MEASURES, groupings: REPORT_MAX_GROUPINGS, groupsShown: REPORT_MAX_GROUPS_SHOWN },
  };
}

/** GET /v1/report-templates (listReportTemplates, REP-05): templates with their definitions. */
export function listReportTemplates(): { templates: Array<{ key: string; title: string; definition: ReportDefinition }> } {
  return { templates: reportTemplates() };
}
