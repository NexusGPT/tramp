import type { SignedFileLink } from "@tramp/contracts";
import type { UseCaseContext } from "../../../ports/index.js";
import { EXPORT_LINK_SECONDS } from "../constants.js";
import { newV2Id } from "../db.js";
import { exportBytes, exportRows } from "../export-file.js";
import { ExportReportBody, parseInput } from "../inputs.js";
import { callOf } from "./context.js";

/**
 * POST /v1/reports/export (exportReport, REP-17): the report as CSV with its CURRENT settings, unsaved changes
 * included; an aggregated export of a chart report holds its groups and a total row equal to the screen's total, a
 * raw export or a data-table report holds the records. The file is stored and answered as a signed link. Over
 * DOWNLOAD_MAX_ROWS it becomes a run and a notice: that needs the export_run store (501 naming it until then).
 * Exports never change any record's state (section 7).
 */
export async function exportReport(ctx: UseCaseContext, body: unknown): Promise<{ id: string; fileName: string; rows: number; link: SignedFileLink }> {
  const c = callOf(ctx);
  const input = parseInput(ExportReportBody, body, "body");
  const file = await exportRows(c.sql, { definition: input.definition, dataset: null, content: input.content, asOf: c.today }, c.session.entityIds);
  const id = newV2Id("xfl");
  const base = (input.title ?? "report").replace(/[^A-Za-z0-9 _-]/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "report";
  const fileName = `${base}-${c.today}.csv`;
  const key = `exports/reports/${c.session.organisationId}/${id}/${fileName}`;
  await ctx.ports.files.put({ key, bytes: exportBytes(file), contentType: "text/csv" });
  const link = await ctx.ports.files.signedRead({ key, fileName, contentType: "text/csv", expiresInSeconds: EXPORT_LINK_SECONDS });
  return { id, fileName, rows: file.rows.length, link };
}
