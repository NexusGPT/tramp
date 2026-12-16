import type pg from "pg";
import { randomBody } from "../../core/ids.js";
import { ApiFailure } from "../../ports/index.js";

/**
 * SQL for the bills-intake part. The stores and columns of bill-pay.md section 5 that migration 0003 lacks (the
 * `intake_setting` table; bill, document and supplier columns; the `archived` stage) come with schema-seams-v2's
 * 0004 (docs/lanes/svc-bills-intake.md "Core seams"). Until then a call that reaches one answers 501 not_built
 * NAMING it (the lead's rule: never an empty list, a 404 or a 409 that hides the gap).
 */
export type Sql = <R extends pg.QueryResultRow>(text: string, values: unknown[]) => Promise<R[]>;

const UNDEFINED_TABLE = "42P01";
const UNDEFINED_COLUMN = "42703";
const NOT_NULL = "23502";
const CHECK = "23514";

/** The 501 a missing store, column or value names; null when the error is something else. */
export function gapOf(error: unknown): ApiFailure | null {
  const e = error as { code?: unknown; message?: unknown; table?: unknown; column?: unknown; constraint?: unknown };
  const message = typeof e?.message === "string" ? e.message : "";
  const gap = (what: string) => new ApiFailure("not_built", `${what} is not in the database yet: it comes with schema-seams-v2 (bill-pay.md section 5)`);
  // The name sits in quotes whatever the server's language: "intake_setting" (English) or « intake_setting » (French).
  const quoted = /["«]\s*([\w.]+)\s*["»]/.exec(message)?.[1] ?? "?";
  if (e?.code === UNDEFINED_TABLE) return gap(`the store ${quoted}`);
  if (e?.code === UNDEFINED_COLUMN) return gap(`the column ${quoted}`);
  if (e?.code === NOT_NULL && e.table === "bill" && ["number", "total_cents", "due_on", "iban"].includes(String(e.column))) return gap(`a draft bill without ${String(e.column)} (bill.${String(e.column)} nullable)`);
  if (e?.code === CHECK && e.constraint === "bill_stage_check") return gap("the bill stage 'archived'");
  if (e?.code === CHECK && (e.constraint === "bill_total_currency_check" || e.constraint === "bill_vat_currency_check")) return gap("a bill currency other than EUR");
  return null;
}

/** Parameterised SQL on a pool or a transaction's client; a missing store or column becomes 501 naming it. */
export function billsSql(q: pg.Pool | pg.PoolClient): Sql {
  return async <R extends pg.QueryResultRow>(text: string, values: unknown[]) => {
    try {
      return (await q.query<R>(text, values)).rows;
    } catch (error) {
      throw gapOf(error) ?? error;
    }
  };
}

/** Runs `work` in one transaction of the pool; a gap rolls it back and answers 501. */
export async function inTransaction<T>(pool: pg.Pool, work: (sql: Sql) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const out = await work(billsSql(client));
    await client.query("COMMIT");
    return out;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** A version 2 id: `<prefix>_<20 random>` (the shape every 0003 CHECK asks). */
export function newV2Id(prefix: string): string {
  return `${prefix}_${randomBody(20)}`;
}

/** Money of two columns, or null. */
export const money = (cents: unknown, currency: unknown) => (cents === null || cents === undefined ? null : { cents: Number(cents), currency: String(currency ?? "EUR") });
