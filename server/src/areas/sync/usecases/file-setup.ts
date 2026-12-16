import { z } from "zod";
import { dbOf, requireEntityInScope, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { writeChartList } from "../adapters/chart-store.js";
import { activeConnectionOf } from "../adapters/connection-store.js";
import { layoutIn, layoutsOf, saveLayout } from "../adapters/export-store.js";
import type { LayoutRow } from "../adapters/export-store.js";
import { parseChartCsv } from "../domain/csv.js";
import { FILE_PROVIDERS } from "../domain/providers.js";
import { SUBJECT_KINDS } from "../domain/rules.js";
import { parse } from "./parse.js";

/** docs/CONSTANTS.md C19 MAX_UPLOAD_BYTES: "A chart file is at most 10 MB." */
export const MAX_CHART_BYTES = 10 * 1024 * 1024;

export const ChartFileBody = z
  .object({
    entityId: z.string(),
    file: z.object({ fileName: z.string().min(1).max(200), contentType: z.enum(["text/csv", "text/plain", "application/vnd.ms-excel"]), contentBase64: z.string().min(1) }).strict(),
  })
  .strict();

/** Upload the chart (4.6, SYNC-24): columns code and name; each row becomes a ledger account of the file connection. */
export async function uploadChartFile(ctx: UseCaseContext, rawBody: unknown): Promise<{ id: string; accounts: number; refused: Array<{ line: number; problem: string }> }> {
  const session = sessionOf(ctx);
  const body = parse(ChartFileBody, rawBody);
  requireEntityInScope(session, body.entityId);
  const bytes = Buffer.from(body.file.contentBase64, "base64");
  if (bytes.byteLength > MAX_CHART_BYTES) throw new ApiFailure("invalid", "the chart file is over 10 MB", { fields: [{ path: "file", problem: "over 10 MB" }] });
  const db = dbOf(ctx);
  const conn = await activeConnectionOf(db.pool, body.entityId);
  if (!conn || !FILE_PROVIDERS.has(conn.provider)) throw new ApiFailure("invalid", "this entity has no file connection: set one up first");
  const { options, refused } = parseChartCsv(bytes.toString("utf8"));
  if (options.length === 0) throw new ApiFailure("invalid", "the file holds no account", { fields: refused.map((r) => ({ path: `line ${r.line}`, problem: r.problem })) });
  const accounts = await withTransaction(db, (tx) =>
    writeChartList(tx, {
      organisationId: session.organisationId,
      entityId: body.entityId,
      provider: "file",
      origin: "file",
      list: { kind: "ledger_account", remoteId: "chart", name: "Ledger account", options: options.map((o) => ({ remoteId: o.code, code: o.code, name: o.name })) },
    }),
  );
  return { id: conn.id, accounts, refused };
}

const Column = z.object({ name: z.string().trim().min(1).max(100), content: z.string().max(100).nullable(), fixedValue: z.string().max(200).nullable(), shown: z.boolean(), order: z.number().int().min(1).max(200) }).strict();

export const LayoutBody = z
  .object({
    entityId: z.string(),
    name: z.string().trim().min(1).max(100),
    subjectKind: z.enum(SUBJECT_KINDS),
    columns: z.array(Column).min(1).max(100),
    refundsNegative: z.boolean(),
    preset: z.enum(["standard", "iif"]).nullable(),
  })
  .strict();

export async function listExportLayouts(ctx: UseCaseContext, rawQuery: unknown): Promise<{ items: LayoutRow[] }> {
  const session = sessionOf(ctx);
  const q = parse(z.object({ entityId: z.string().optional() }).strict(), rawQuery ?? {});
  return { items: await layoutsOf(dbOf(ctx).pool, q.entityId ? [q.entityId] : session.entityIds) };
}

/** Creates or replaces a layout (4.10). Two columns of one name → invalid. */
export async function setExportLayout(ctx: UseCaseContext, layoutId: string, rawBody: unknown): Promise<LayoutRow> {
  const session = sessionOf(ctx);
  const body = parse(LayoutBody, rawBody);
  requireEntityInScope(session, body.entityId);
  if (!/^xly_[0-9a-z]{6,40}$/.test(layoutId)) throw new ApiFailure("invalid", "a layout id is xly_ then 6 to 40 lowercase letters or digits");
  const names = body.columns.map((c) => c.name.toLowerCase());
  if (new Set(names).size !== names.length) throw new ApiFailure("invalid", "two columns have one name", { fields: [{ path: "columns", problem: "two columns have one name" }] });
  const db = dbOf(ctx).pool;
  await saveLayout(db, session.organisationId, { id: layoutId, ...body });
  const saved = await layoutIn(db, session.entityIds, layoutId);
  if (!saved) throw new ApiFailure("not_found", "no such record");
  return saved;
}
