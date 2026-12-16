import type pg from "pg";
import { randomBody } from "../../core/ids.js";
import { ApiFailure } from "../../ports/index.js";

/** Parameterised SQL on the pool or on one transaction's client. Values always travel as parameters. */
export type Sql = <R extends pg.QueryResultRow>(text: string, values: unknown[]) => Promise<R[]>;

export function sqlOf(q: pg.Pool | pg.PoolClient): Sql {
  return async <R extends pg.QueryResultRow>(text: string, values: unknown[]) => (await q.query<R>(text, values)).rows;
}

/** A new id of a version 2 record: its prefix (docs/DIGEST-V2.md "Id prefixes per record") and 20 random characters. */
export function newV2Id(prefix: string): string {
  return `${prefix}_${randomBody(20)}`;
}

/**
 * The stores of docs/spec/dashboards.md section 5 that migration 0003 has no table for yet (docs/CONTRACT-V2.md
 * "Known gaps"; contract-fix-v2 adds them). A route of such a store answers 501 not_built NAMING the store, never
 * an empty list or a 404 that hides the gap (the lead's rule for area services, 15 Dec 2026).
 */
export type ReportStore = "share" | "scheduled_export" | "export_run" | "export_target" | "saved_view" | "insight" | "warehouse_credential" | "software_app";

const present = new WeakMap<pg.Pool, Set<string>>();

/** Throws 501 not_built when the store's table does not exist. A table found once is remembered for this pool. */
export async function requireStore(pool: pg.Pool, store: ReportStore): Promise<void> {
  if (await hasStore(pool, store)) return;
  throw new ApiFailure("not_built", `the store '${store}' has no table yet (docs/spec/dashboards.md section 5; migration owner contract-fix-v2)`);
}

/** Whether the store's table exists (to_regclass, so a missing table is a plain false and never an error). */
export async function hasStore(pool: pg.Pool, store: ReportStore): Promise<boolean> {
  const known = present.get(pool) ?? new Set<string>();
  present.set(pool, known);
  if (known.has(store)) return true;
  const found = await pool.query<{ t: string | null }>(`SELECT to_regclass($1)::text AS t`, [`public.${store}`]);
  if (found.rows[0]?.t === null || found.rows[0]?.t === undefined) return false;
  known.add(store);
  return true;
}

/** Cents read as text from SQL (bigint, numeric) as a safe integer. */
export function centsOf(text: string | null): number {
  if (text === null) return 0;
  const n = Number(text);
  if (!Number.isSafeInteger(n)) throw new Error(`a cent amount out of range: ${text}`);
  return n;
}

/**
 * Postgres errors that mean the STORED SHAPE cannot hold this part's record (a column missing or misread by migration
 * 0003, a unique key the store's rule needs): undefined column, NOT NULL, CHECK, wrong type, ON CONFLICT with no
 * matching key. They answer 501 naming the table and Postgres's own words, never a 500 that hides the gap.
 */
const SHAPE_ERRORS = new Set(["42703", "23502", "23514", "22007", "22008", "22P02", "42P10", "42804"]);

export async function asStore<T>(store: ReportStore, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string" && SHAPE_ERRORS.has(code)) {
      throw new ApiFailure("not_built", `the table '${store}' of migration 0003 cannot hold this record yet: ${(err as Error).message} (svc-reports schema list)`);
    }
    throw err;
  }
}
