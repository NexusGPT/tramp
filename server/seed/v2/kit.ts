import { V2 } from "@tramp/contracts";
import { toRow, v2Tables, type Table } from "../../src/db/schema-v2/map.js";
import type { TableRows } from "../rows.js";

/**
 * Version 2 records of the seed: one list per data-map record (the table of the same name, migration 0003),
 * in the contract's own shapes (contracts/src/v2). Each one is parsed by its contract schema before it is
 * written, and turned into its table's row by the one column map (server/src/db/schema-v2/map.ts toRow), so the
 * seed cannot drift from the tables.
 */
export type V2Record = Record<string, unknown> & { id: string };
export type V2Records = Record<string, V2Record[]>;

export const money = (cents: number, currency = "EUR") => ({ cents, currency });
/** A signed amount: cents is never negative, the sign says which way (contract SignedMoney). */
export const signed = (cents: number, currency = "EUR") => ({ cents: Math.abs(cents), currency, sign: cents < 0 ? "negative" : "positive" });
/** A rate: micros of the currency per unit (contract Rate), e.g. €0.4000 per km = 400000 micros. */
export const rate = (micros: number, currency: string, per: string) => ({ micros, currency, per });

export function mergeV2(into: V2Records, part: V2Records): V2Records {
  for (const [name, list] of Object.entries(part)) (into[name] ??= []).push(...list);
  return into;
}

/** Every record parsed by its contract schema; a bad or repeated one stops the seed by its record and id. */
export function parseV2(records: V2Records): V2Records {
  const schemas = V2.V2_RECORDS as Record<string, { safeParse: (v: unknown) => { success: boolean; data?: unknown; error?: { message: string } } }>;
  const out: V2Records = {};
  for (const [name, list] of Object.entries(records)) {
    const schema = schemas[name];
    if (!schema) throw new Error(`seed v2: no contract record named ${name}`);
    const seen = new Set<string>();
    out[name] = list.map((value) => {
      const parsed = schema.safeParse(value);
      if (!parsed.success) throw new Error(`seed v2 record ${value.id} (${name}) breaks the contract: ${parsed.error?.message ?? "?"}`);
      if (seen.has(value.id)) throw new Error(`seed v2 record id ${value.id} (${name}) appears twice`);
      seen.add(value.id);
      return parsed.data as V2Record;
    });
  }
  return out;
}

/**
 * Tables in an order where every foreign key between version 2 tables that the seed FILLS points at a table
 * written earlier. A key every seed row leaves null is not an edge, which breaks the two cycles of 0003
 * (accounting_field.default_option_id with field_option.field_id; budget_line's own parent) the seed's way.
 */
function insertOrder(tables: Table[], filled: (t: Table, column: string) => boolean): Table[] {
  const byName = new Map(tables.map((t) => [t.name, t]));
  const done = new Set<string>();
  const order: Table[] = [];
  const visit = (t: Table, path: string[]): void => {
    if (done.has(t.name)) return;
    if (path.includes(t.name)) throw new Error(`seed v2: a filled foreign key cycle through ${[...path, t.name].join(" -> ")}`);
    for (const fk of t.foreignKeys) {
      const target = byName.get(fk.refTable);
      if (target && target.name !== t.name && filled(t, fk.column)) visit(target, [...path, t.name]);
    }
    done.add(t.name);
    order.push(t);
  };
  for (const t of tables) visit(t, []);
  return order;
}

/** The version 2 records as table rows, parents first; tables with no seed record are left out. */
export function v2TableRows(records: V2Records): TableRows[] {
  const rowsOf = new Map(v2Tables().map((t) => [t.name, (records[t.name] ?? []).map((value) => toRow(t, value))]));
  const filled = (t: Table, column: string) => (rowsOf.get(t.name) ?? []).some((r) => r[column] !== null && r[column] !== undefined);
  return insertOrder(v2Tables(), filled)
    .filter((t) => (rowsOf.get(t.name) ?? []).length > 0)
    .map((t) => {
      const columns = t.columns.map((c) => c.name);
      return { table: t.name, columns, rows: (rowsOf.get(t.name) ?? []).map((r) => columns.map((c) => r[c] ?? null)) };
    });
}

/** The names of every version 2 table (the seed empties them all before it loads). */
export const v2TableNames = (): string[] => v2Tables().map((t) => t.name);
