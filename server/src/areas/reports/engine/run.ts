import type { Dataset } from "../catalogue/types.js";
import { centsOf } from "../db.js";
import type { Sql } from "../db.js";
import type { ReportDefinition } from "../definition.js";
import { primaryDate } from "../definition.js";
import { GRAIN_SQL, whereOf } from "./where.js";
import type { Period } from "./where.js";

export type MeasureValue = number | { cents: number; currency: "EUR" };
export interface ResultRow {
  groups: Array<{ dimension: string; key: string; label: string }>;
  /** Start of the time grain (YYYY-MM-DD), or null with no grain. */
  period: string | null;
  values: Record<string, MeasureValue>;
  /** Source records in this row. */
  records: number;
}
export interface ReportResult {
  dataset: string;
  measures: Array<{ key: string; label: string; money: boolean }>;
  groupBy: Array<{ key: string; label: string }>;
  rows: ResultRow[];
  total: Record<string, MeasureValue>;
  /** Source records over the whole result (every row, not only the rows shown). */
  rowCount: number;
  /** More groups exist than the rows shown (REPORT_MAX_GROUPS_SHOWN or the definition's limit). */
  truncated: boolean;
  /** Section 8: the dataset's source holds nothing for a reason a screen says. */
  emptyWhy: string | null;
}

type Raw = Record<string, string | null>;

/**
 * THE report engine (docs/spec/dashboards.md section 8): one definition becomes one parametrised SQL query on
 * tramp's Postgres, filtered by the caller's scope. A money measure is integer cents (half-up rounding happens in
 * SQL, on numeric, once). Groups are ordered by the definition's sort, else by the first measure, largest first.
 */
export async function runDefinition(sql: Sql, def: ReportDefinition, ds: Dataset, entityIds: readonly string[], period: Period | null): Promise<ReportResult> {
  const where = whereOf({ def, ds, entityIds, period });
  const measures = def.measures.map((k) => {
    const m = ds.measures.find((x) => x.key === k);
    if (m === undefined) throw new Error(`runDefinition: unchecked measure ${k}`);
    return m;
  });
  const dims = def.groupBy.map((k) => {
    const d = ds.dimensions.find((x) => x.key === k);
    if (d === undefined) throw new Error(`runDefinition: unchecked grouping ${k}`);
    return d;
  });
  const grain = def.timeGrain === null ? null : `to_char(date_trunc(${GRAIN_SQL[def.timeGrain]}, ${primaryDate(def, ds)}), 'YYYY-MM-DD')`;
  const select = [
    ...dims.flatMap((d, i) => [`(${d.keySql})::text AS g${i}k`, `(${d.labelSql})::text AS g${i}l`]),
    ...(grain === null ? [] : [`${grain} AS period`]),
    ...measures.map((m, i) => `(${m.sql})::text AS m${i}`),
    "COUNT(*)::text AS n",
  ];
  const groupCols = [...dims.flatMap((_d, i) => [`g${i}k`, `g${i}l`]), ...(grain === null ? [] : ["period"])];
  // An output name cannot sit inside an expression of ORDER BY: a measure orders by its own aggregate, a grouping by its name.
  const sortBy = def.sort?.by;
  const measureSql = (key: string | undefined) => measures.find((m) => m.key === key)?.sql ?? measures[0]?.sql ?? "COUNT(*)";
  const sortExpr = sortBy === undefined ? `(${measureSql(undefined)})` : sortBy === "period" ? "period" : def.measures.includes(sortBy) ? `(${measureSql(sortBy)})` : `g${def.groupBy.indexOf(sortBy)}l`;
  const dir = def.sort?.dir ?? "desc";
  const order = grain !== null && sortBy === undefined ? "period ASC" : `${sortExpr} ${dir.toUpperCase()} NULLS LAST`;
  const limit = def.limit;
  const grouped = groupCols.length === 0
    ? []
    : await sql<Raw>(
        `SELECT ${select.join(", ")} FROM ${ds.from} WHERE ${where.text} GROUP BY ${groupCols.join(", ")} ORDER BY ${order}, ${groupCols.join(", ")} LIMIT ${limit + 1}`,
        where.values,
      );
  const totalRow = (await sql<Raw>(`SELECT ${measures.map((m, i) => `(${m.sql})::text AS m${i}`).join(", ")}, COUNT(*)::text AS n FROM ${ds.from} WHERE ${where.text}`, where.values))[0] ?? {};
  const valuesOf = (r: Raw): Record<string, MeasureValue> =>
    Object.fromEntries(measures.map((m, i) => [m.key, m.money ? { cents: centsOf(r[`m${i}`] ?? null), currency: "EUR" as const } : Number(r[`m${i}`] ?? 0)]));
  const shown = grouped.slice(0, limit);
  return {
    dataset: ds.key,
    measures: measures.map((m) => ({ key: m.key, label: m.label, money: m.money })),
    groupBy: dims.map((d) => ({ key: d.key, label: d.label })),
    rows: shown.map((r) => ({
      groups: dims.map((d, i) => ({ dimension: d.key, key: r[`g${i}k`] ?? "", label: r[`g${i}l`] ?? "" })),
      period: grain === null ? null : (r.period ?? null),
      values: valuesOf(r),
      records: Number(r.n ?? 0),
    })),
    total: valuesOf(totalRow),
    rowCount: Number(totalRow.n ?? 0),
    truncated: grouped.length > limit,
    emptyWhy: Number(totalRow.n ?? 0) === 0 ? ds.emptyWhy : null,
  };
}
