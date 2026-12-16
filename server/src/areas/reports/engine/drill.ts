import type { Dataset } from "../catalogue/types.js";
import { DRILL_MAX_ROWS } from "../constants.js";
import { centsOf } from "../db.js";
import type { Sql } from "../db.js";
import type { ReportDefinition } from "../definition.js";
import { whereOf } from "./where.js";
import type { Period } from "./where.js";

export interface DrillRow {
  /** The record's id; each row opens its own screen (REP-06). */
  id: string;
  date: string;
  label: string;
  entity: string;
  amount: { cents: number; currency: "EUR" };
}
export interface DrillResult {
  rows: DrillRow[];
  /** Every matching record, also those past DRILL_MAX_ROWS. */
  count: number;
  sum: { cents: number; currency: "EUR" };
  truncated: boolean;
}

/**
 * The records behind one clicked bar, slice or point (REP-06): the report's own filters, the caller's scope, and
 * the clicked group values. Its count and sum are computed over every match, so they equal the clicked value.
 * Also the raw rows of a data-table export (no group values).
 */
export async function drillDefinition(
  sql: Sql,
  input: { def: ReportDefinition; ds: Dataset; entityIds: readonly string[]; period: Period | null; groups: Readonly<Record<string, string>>; periodStart: string | null; max?: number },
): Promise<DrillResult> {
  const { def, ds } = input;
  const where = whereOf({ def, ds, entityIds: input.entityIds, period: input.period, match: { groups: input.groups, periodStart: input.periodStart } });
  const max = input.max ?? DRILL_MAX_ROWS;
  const r = ds.record;
  const rows = await sql<{ id: string; date: string; label: string; entity: string; cents: string }>(
    `SELECT ${r.idSql} AS id, to_char(${r.dateSql}, 'YYYY-MM-DD') AS date, (${r.labelSql})::text AS label, (${r.entitySql})::text AS entity, (${r.amountSql})::text AS cents
       FROM ${ds.from} WHERE ${where.text} ORDER BY ${r.dateSql} DESC, ${r.idSql} LIMIT ${max}`,
    where.values,
  );
  const agg = (await sql<{ n: string; s: string | null }>(`SELECT COUNT(*)::text AS n, SUM(${r.amountSql})::text AS s FROM ${ds.from} WHERE ${where.text}`, where.values))[0];
  const count = Number(agg?.n ?? 0);
  return {
    rows: rows.map((x) => ({ id: x.id, date: x.date, label: x.label, entity: x.entity, amount: { cents: centsOf(x.cents), currency: "EUR" } })),
    count,
    sum: { cents: centsOf(agg?.s ?? null), currency: "EUR" },
    truncated: count > rows.length,
  };
}
