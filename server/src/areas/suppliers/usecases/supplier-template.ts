import { listSupplierRows } from "../adapters/supplier-store.js";
import { parseOr400 } from "../domain/basics.js";
import { SUP_IMPORT_MAX_ROWS } from "../domain/constants.js";
import { toCsv } from "../domain/csv.js";
import { TemplateQuery } from "../domain/schemas.js";
import type { Deps } from "./deps.js";

/** The columns of the supplier file (SUP-14, SUP-15). `id` is filled only in the update template. */
export const IMPORT_COLUMNS = ["id", "name", "email", "iban", "holder_name"] as const;

/**
 * GET /v1/suppliers/template (SUP-14): the CSV to fill. `create` is the header alone; `update` holds one row per
 * supplier of the organisation (id, name, email) to edit and import back. Every cell goes through the contract's
 * escaping rule (HR-SUP-12: a name `=HYPERLINK("x")` leaves as `'=HYPERLINK("x")`). Answered inline as base64.
 */
export async function supplierTemplate(d: Deps, query: unknown): Promise<Record<string, unknown>> {
  const q = parseOr400(TemplateQuery, query);
  const rows = q.mode === "update" ? await listSupplierRows(d.db.pool, d.session.organisationId, { search: null, after: null, limit: SUP_IMPORT_MAX_ROWS, hasVat: false }) : [];
  const csv = toCsv(IMPORT_COLUMNS, rows.map((r) => [r.id, r.name, r.email, null, null]));
  return {
    file: { fileName: `suppliers-${q.mode}.csv`, contentType: "text/csv", contentBase64: Buffer.from(csv, "utf8").toString("base64") },
    rows: rows.length,
  };
}
