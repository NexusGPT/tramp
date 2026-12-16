/**
 * The shape of one dataset of the report catalogue (docs/spec/dashboards.md section 7 "Datasets of the catalogue").
 * Every SQL fragment here is a CONSTANT of the code: a request only names keys, and the engine refuses a key the
 * catalogue does not hold (section 7: "The engine accepts only keys of the catalogue. It never accepts SQL text").
 */
export interface Dimension {
  key: string;
  label: string;
  /** The value a filter compares and a drill matches (an id where the record has one). */
  keySql: string;
  /** The words a person reads. */
  labelSql: string;
}

export interface Measure {
  key: string;
  label: string;
  /** An aggregate over the dataset's rows. */
  sql: string;
  /** A money measure answers {cents, currency}; any other answers a plain number. */
  money: boolean;
}

export interface DateField {
  key: string;
  label: string;
  sql: string;
}

export const CHARTS = ["bar", "line", "pie", "area", "sankey", "table"] as const;
export type Chart = (typeof CHARTS)[number];

export interface Dataset {
  key: string;
  label: string;
  /** FROM clause with its joins. */
  from: string;
  /** The entity column every row is filtered on: `= ANY(the caller's entityIds)`, always, first. */
  scopeSql: string;
  /** A fixed condition of the dataset (null: none). */
  baseWhere: string | null;
  /** One source record, for a drill and a raw export. */
  record: { idSql: string; dateSql: string; labelSql: string; entitySql: string; amountSql: string };
  dimensions: Dimension[];
  measures: Measure[];
  dates: DateField[];
  charts: readonly Chart[];
  /** Words a screen shows when the dataset's source holds nothing for a reason (section 8: "No bank link"). */
  emptyWhy: string | null;
}

/** The entity grouping every dataset offers. */
export function entityDimension(entityIdSql: string): Dimension {
  return { key: "entity", label: "Entity", keySql: entityIdSql, labelSql: "e.name" };
}

/** The amount filter of a dataset: `gte` and `lte` on its cents (e.g. "amount ≥ €500"). */
export const AMOUNT_FIELD = "amount";
