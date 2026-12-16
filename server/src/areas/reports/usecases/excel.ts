import { z } from "zod";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { DATASETS } from "../catalogue/datasets.js";
import { checkDefinition, parseDefinition } from "../definition.js";
import { drillDefinition } from "../engine/drill.js";
import { runDefinition } from "../engine/run.js";
import { parseInput } from "../inputs.js";
import { callOf } from "./context.js";

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const DataQuery = z.object({ from: IsoDate.optional(), to: IsoDate.optional() }).strict();
const FormulaBody = z.object({ name: z.string().min(1).max(40), arguments: z.array(z.union([z.string().max(200), z.number()])).max(5) }).strict();

/**
 * The Excel add-in's two requests (REP-23): read-only data and formulas, through the same engine and the same scope.
 * The add-in's sign-in with a developer token (`:read` scopes, developer-platform.md) is the core's and
 * svc-developer's: today the routes are session routes (the route table's `auth`).
 */
export async function getExcelData(ctx: UseCaseContext, dataType: string, query: unknown): Promise<{ dataType: string; rows: Array<{ id: string; date: string; name: string; entity: string; amount: number; currency: string; url: string }> }> {
  const c = callOf(ctx);
  const q = parseInput(DataQuery, query, "query");
  if (DATASETS[dataType] === undefined) throw new ApiFailure("invalid", `no data type '${dataType}'`, { fields: [{ path: "/params/dataType", problem: `one of ${Object.keys(DATASETS).join(", ")}` }] });
  const def = parseDefinition({ dataset: dataType, measures: ["count"], chart: "table" });
  const ds = checkDefinition(def);
  const d = await drillDefinition(c.sql, { def, ds, entityIds: c.session.entityIds, period: { from: q.from ?? null, to: q.to ?? null }, groups: {}, periodStart: null, max: 50_000 });
  return { dataType, rows: d.rows.map((r) => ({ id: r.id, date: r.date, name: r.label, entity: r.entity, amount: r.amount.cents / 100, currency: r.amount.currency, url: `/records/${r.id}` })) };
}

/** `=TRAMP.SPEND(from, to, entity name?)`: the spending total, equal to the same report's total (REP-23's check). */
export async function evalExcelFormula(ctx: UseCaseContext, body: unknown): Promise<{ name: string; value: number }> {
  const c = callOf(ctx);
  const input = parseInput(FormulaBody, body, "body");
  if (input.name.toUpperCase() !== "SPEND") throw new ApiFailure("invalid", `no formula '${input.name}'`, { fields: [{ path: "/body/name", problem: "SPEND is the formula built so far" }] });
  const [from, to, entityName] = input.arguments.map(String);
  if (from === undefined || to === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    throw new ApiFailure("invalid", "SPEND takes a from date and a to date", { fields: [{ path: "/body/arguments", problem: "YYYY-MM-DD, YYYY-MM-DD, entity name" }] });
  }
  const filters = entityName === undefined ? [] : [{ field: "entity", op: "contains" as const, value: entityName }];
  const def = parseDefinition({ dataset: "spending", measures: ["sum_amount"], filters, dateFilters: [{ field: "movement_date", from, to, primary: true }], chart: "table" });
  const result = await runDefinition(c.sql, def, checkDefinition(def), c.session.entityIds, null);
  const total = result.total.sum_amount;
  return { name: "SPEND", value: typeof total === "number" ? total : total === undefined ? 0 : total.cents / 100 };
}
