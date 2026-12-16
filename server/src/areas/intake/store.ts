import { createHash } from "node:crypto";
import type pg from "pg";
import { randomBody } from "../../core/ids.js";
import { ApiFailure } from "../../ports/index.js";

/**
 * The stores of this area (docs/spec/extension.md section 5), all tables of migration 0003. A database without one
 * of them (an older copy) answers 501 not_built NAMING the store (the lead's rule: never an empty list, a 404 or a 409
 * that hides the gap).
 */
export const INTAKE_STORES = ["intake_address", "client_install", "mail_reading", "receipt_fetch", "site_use", "intake_mail"] as const;
export type IntakeStore = (typeof INTAKE_STORES)[number];

/** Postgres "undefined_table". */
const UNDEFINED_TABLE = "42P01";

/** The store a missing-table error names, or null when the error is something else. */
export function missingStoreOf(error: unknown): IntakeStore | null {
  const e = error as { code?: unknown; message?: unknown };
  if (e?.code !== UNDEFINED_TABLE || typeof e.message !== "string") return null;
  return INTAKE_STORES.find((s) => e.message === `relation "${s}" does not exist`) ?? null;
}

export function notBuiltStore(store: IntakeStore): ApiFailure {
  return new ApiFailure("not_built", `the store ${store} has no table yet in migration 0003 (extension.md section 5; listed to the lead)`);
}

export type Sql = <R extends pg.QueryResultRow>(text: string, values: unknown[]) => Promise<R[]>;

/** Parameterised SQL on a pool or a transaction's client; a missing store of this area becomes 501 naming it. */
export function intakeSql(q: pg.Pool | pg.PoolClient): Sql {
  return async <R extends pg.QueryResultRow>(text: string, values: unknown[]) => {
    try {
      return (await q.query<R>(text, values)).rows;
    } catch (error) {
      const store = missingStoreOf(error);
      if (store !== null) throw notBuiltStore(store);
      throw error;
    }
  };
}

/** A new id of a version 2 record: its prefix (docs/DIGEST-V2.md) then 20 random lowercase letters or digits. */
export function newIntakeId(prefix: "ina" | "cli" | "mrd" | "rcf" | "stu"): string {
  return `${prefix}_${randomBody(20)}`;
}

/** One email always gets the same log id: the `intake_mail` primary key is the read-once guard (H3). */
export function intakeMailId(connectionId: string, messageId: string): string {
  return `iml_${createHash("sha256").update(`${connectionId}\n${messageId}`).digest("hex").slice(0, 24)}`;
}

/** An organisation setting of extension.md section 5 read without requiring its column: absent reads as null. */
export async function organisationSetting(sql: Sql, organisationId: string, column: string): Promise<boolean | null> {
  const rows = await sql<{ v: string | null }>(`SELECT to_jsonb(o) ->> $2 AS v FROM organisation o WHERE o.id = $1`, [organisationId, column]);
  const v = rows[0]?.v;
  return v === "true" ? true : v === "false" ? false : null;
}
