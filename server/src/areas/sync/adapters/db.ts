import type pg from "pg";
import { randomBody } from "../../../core/ids.js";

/** A pool or one client of a transaction: every store function takes either. */
export type Db = Pick<pg.Pool, "query"> | pg.PoolClient;

/** A new id of a version 2 store: its prefix (contracts/src/v2/records.ts) then 20 random lowercase letters or digits. */
export function newIdOf(prefix: string): string {
  return `${prefix}_${randomBody(20)}`;
}

/** Integer of a bigint column (node-postgres returns text for bigint). */
export function int(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error(`not a safe integer: ${String(value)}`);
  return n;
}

/** A date column as YYYY-MM-DD (node-postgres gives a Date for `date`; the copy runs in Europe/Brussels). */
export function dateText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

/** An instant column as ISO text, or null. */
export function instantText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}
