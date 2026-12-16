import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { RECEIPT_LINK_MINUTES, ZIP_MAX_EXPENSES } from "../constants.js";
import { randomBody } from "../../../core/ids.js";
import { zipOf } from "../zip.js";
import { ListQuery, listedExpenses } from "./list-expenses.js";
import type { z } from "zod";

/**
 * POST /v1/expenses/receipts/zip: every receipt of the expenses the list's filters give (the caller's reach only),
 * one ZIP behind a signed link valid EXP_RECEIPT_LINK_MINUTES. File names: <date>_<supplier>_<expense id>_<n>.
 */
export async function exportReceipts(ctx: UseCaseContext, filters: z.infer<typeof ListQuery>): Promise<{ id: string; link: unknown; files: number }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  // EXP-15: the ZIP holds exactly the listed expenses, all of them (every page), never the first page alone
  const listed = await listedExpenses(db, session, filters, ZIP_MAX_EXPENSES + 1);
  if (listed.length > ZIP_MAX_EXPENSES) throw new ApiFailure("invalid", `a ZIP holds at most ${ZIP_MAX_EXPENSES} expenses: narrow the filters`, { fields: [{ path: "body", problem: "too many expenses" }] });
  const ids = listed.map((x) => x.id);
  const r = await db.query<{ expenseId: string; date: string; counterparty: string; fileKey: string; fileName: string }>(
    `SELECT e.id AS "expenseId", to_char(m.date, 'YYYY-MM-DD') AS date, m.counterparty, d.file_key AS "fileKey", d.file_name AS "fileName"
     FROM expense e JOIN movement m ON m.id = e.movement_id JOIN pair p ON p.movement_id = m.id AND p.state <> 'rejected' JOIN document d ON d.id = p.document_id
     WHERE e.organisation_id = $1 AND e.id = ANY($2::text[]) AND m.entity_id = ANY($3::text[]) ORDER BY m.date, e.id, d.id`,
    [session.organisationId, ids, session.entityIds],
  );
  if (r.rows.length === 0) throw new ApiFailure("not_found", "no receipt on these expenses");
  const entries = [];
  for (const [n, f] of r.rows.entries()) {
    const ext = f.fileName.includes(".") ? f.fileName.slice(f.fileName.lastIndexOf(".")) : "";
    entries.push({ name: `${f.date}_${f.counterparty.replace(/[^A-Za-z0-9]+/g, "-").slice(0, 40)}_${f.expenseId}_${n + 1}${ext}`, bytes: await ctx.ports.files.get(f.fileKey) });
  }
  const id = `zip_${randomBody(20)}`;
  const key = `${session.organisationId}/receipt-exports/${id}.zip`;
  await ctx.ports.files.put({ key, bytes: zipOf(entries), contentType: "application/zip" });
  const link = await ctx.ports.files.signedRead({ key, fileName: "receipts.zip", contentType: "application/zip", expiresInSeconds: RECEIPT_LINK_MINUTES * 60 });
  return { id, link, files: entries.length };
}
