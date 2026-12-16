import { CHARTS, entityDimension } from "./types.js";
import type { Dataset } from "./types.js";

/**
 * The datasets of the built areas (docs/spec/dashboards.md section 7 "Datasets of the catalogue"). Pay-back
 * requests, purchase requests, budgets and trips are offered when their areas ship (REP-07: a dataset of an area
 * not yet built is ABSENT, never empty). Version 1 money columns are EUR only (CHECK in 0001), so a sum never
 * mixes currencies here.
 */
const PAIRED = `EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = m.id AND p.state IN ('sure', 'confirmed'))`;

export const SPENDING: Dataset = {
  key: "spending",
  label: "Spending",
  from: "movement m JOIN entity e ON e.id = m.entity_id",
  scopeSql: "m.entity_id",
  baseWhere: "m.direction = 'out'",
  record: { idSql: "m.id", dateSql: "m.date", labelSql: "m.counterparty", entitySql: "e.name", amountSql: "m.amount_cents" },
  dimensions: [
    entityDimension("m.entity_id"),
    { key: "supplier", label: "Supplier", keySql: "m.counterparty", labelSql: "m.counterparty" },
    { key: "matched_state", label: "Matched state", keySql: `CASE WHEN ${PAIRED} THEN 'matched' ELSE 'waiting' END`, labelSql: `CASE WHEN ${PAIRED} THEN 'Matched' ELSE 'Waiting' END` },
    { key: "currency", label: "Currency", keySql: "m.amount_currency", labelSql: "m.amount_currency" },
  ],
  measures: [
    { key: "sum_amount", label: "Total", sql: "SUM(m.amount_cents)", money: true },
    { key: "count", label: "Count", sql: "COUNT(*)", money: false },
    { key: "average_amount", label: "Average", sql: "ROUND(AVG(m.amount_cents))", money: true },
    { key: "median_amount", label: "Median", sql: "ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY m.amount_cents))::numeric)", money: true },
  ],
  dates: [{ key: "movement_date", label: "Movement date", sql: "m.date" }],
  charts: CHARTS,
  emptyWhy: "No bank link",
};

export const BILLS: Dataset = {
  key: "bills",
  label: "Bills",
  from: "bill b JOIN entity e ON e.id = b.entity_id JOIN supplier s ON s.id = b.supplier_id",
  scopeSql: "b.entity_id",
  baseWhere: null,
  record: { idSql: "b.id", dateSql: "b.due_on", labelSql: "s.name", entitySql: "e.name", amountSql: "b.total_cents" },
  dimensions: [
    entityDimension("b.entity_id"),
    { key: "supplier", label: "Supplier", keySql: "s.id", labelSql: "s.name" },
    { key: "stage", label: "Stage", keySql: "b.stage", labelSql: "b.stage" },
  ],
  measures: [
    { key: "sum_amount", label: "Total", sql: "SUM(b.total_cents)", money: true },
    { key: "count", label: "Count", sql: "COUNT(*)", money: false },
    { key: "average_amount", label: "Average", sql: "ROUND(AVG(b.total_cents))", money: true },
  ],
  dates: [
    { key: "issued_on", label: "Issued", sql: "b.issued_on" },
    { key: "due_on", label: "Due", sql: "b.due_on" },
  ],
  charts: CHARTS,
  emptyWhy: null,
};

export const PAYMENTS: Dataset = {
  key: "payments",
  label: "Payments",
  from: "payment_order p JOIN entity e ON e.id = p.entity_id JOIN bill b ON b.id = p.bill_id JOIN supplier s ON s.id = b.supplier_id",
  scopeSql: "p.entity_id",
  baseWhere: null,
  record: { idSql: "p.id", dateSql: "(p.created_at AT TIME ZONE 'Europe/Brussels')::date", labelSql: "s.name", entitySql: "e.name", amountSql: "p.amount_cents" },
  dimensions: [
    entityDimension("p.entity_id"),
    { key: "supplier", label: "Supplier", keySql: "s.id", labelSql: "s.name" },
    { key: "state", label: "State", keySql: "p.state", labelSql: "p.state" },
  ],
  measures: [
    { key: "sum_amount", label: "Total", sql: "SUM(p.amount_cents)", money: true },
    { key: "count", label: "Count", sql: "COUNT(*)", money: false },
  ],
  dates: [{ key: "created_on", label: "Created", sql: "(p.created_at AT TIME ZONE 'Europe/Brussels')::date" }],
  charts: CHARTS,
  emptyWhy: null,
};

/** The catalogue, by key. */
export const DATASETS: Readonly<Record<string, Dataset>> = { spending: SPENDING, bills: BILLS, payments: PAYMENTS };

/** The areas whose datasets wait for their area (section 7): never listed until they ship. */
export const NOT_YET_SHIPPED = ["pay_backs", "purchase_requests", "budgets", "trips", "documents_matching"] as const;
