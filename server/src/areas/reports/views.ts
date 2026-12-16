import { z } from "zod";
import { REPORT_NAME_MAX } from "./constants.js";

/**
 * Saved views (REP-29; docs/spec/dashboards.md section 5 `saved_view`, prefix svw_): one record for every table of
 * every area. Read and written only by its owner (another person's view answers not_found). Built-in views are
 * defined here per table and are never stored rows: they cannot be renamed or deleted (not_allowed).
 */
export const TABLE_KEYS = [
  "movements", "expenses", "pay_back", "bills", "payment_orders", "suppliers", "purchase_requests", "purchase_orders", "trips",
  "invoices", "customers", "people", "approvals", "budget_lines", "bank_accounts", "bank_movements", "activity",
  "accounting_review_to_review", "accounting_review_ready", "accounting_review_synced", "ai_keys", "ai_team", "receivables_aging",
] as const;

export interface View {
  id: string;
  organisationId: string;
  ownerPersonId: string | null;
  tableKey: string;
  surface: "web" | "excel";
  name: string;
  builtIn: boolean;
  filters: unknown[];
  dateFilters: unknown[];
  sort: unknown;
  groupBy: unknown[];
  columns: unknown[];
  columnWidths: Record<string, number>;
  isDefault: boolean;
}

/** The built-in "All" view of a table: every row, the table's own columns, no filter. */
export function builtInViews(organisationId: string, tableKey: string, surface: "web" | "excel"): View[] {
  return [{
    id: builtInViewId(tableKey), organisationId, ownerPersonId: null, tableKey, surface, name: "All", builtIn: true,
    filters: [], dateFilters: [], sort: null, groupBy: [], columns: [], columnWidths: {}, isDefault: false,
  }];
}

export function builtInViewId(tableKey: string): string {
  return `svw_builtin${tableKey.replace(/[^a-z0-9]/g, "")}`.slice(0, 44);
}

export function isBuiltInViewId(id: string): boolean {
  return TABLE_KEYS.some((k) => builtInViewId(k) === id);
}

const Json = z.unknown();
const Shape = {
  name: z.string().trim().min(1).max(REPORT_NAME_MAX),
  filters: z.array(Json).max(50),
  dateFilters: z.array(Json).max(10),
  sort: Json,
  groupBy: z.array(z.string().max(60)).max(3),
  columns: z.array(z.string().max(60)).max(100),
  columnWidths: z.record(z.string().max(60), z.number().int().min(20).max(2000)),
  isDefault: z.boolean(),
};
export const CreateViewBody = z
  .object({ tableKey: z.enum(TABLE_KEYS), surface: z.enum(["web", "excel"]).default("web"), ...Shape, filters: Shape.filters.default([]), dateFilters: Shape.dateFilters.default([]), sort: Json.default(null), groupBy: Shape.groupBy.default([]), columns: Shape.columns.default([]), columnWidths: Shape.columnWidths.default({}), isDefault: Shape.isDefault.default(false) })
  .strict();
export const UpdateViewBody = z.object({ name: Shape.name.optional(), filters: Shape.filters.optional(), dateFilters: Shape.dateFilters.optional(), sort: Json.optional(), groupBy: Shape.groupBy.optional(), columns: Shape.columns.optional(), columnWidths: Shape.columnWidths.optional(), isDefault: Shape.isDefault.optional() }).strict();
export const ListViewsQuery = z.object({ tableKey: z.enum(TABLE_KEYS), surface: z.enum(["web", "excel"]).default("web") }).strict();
