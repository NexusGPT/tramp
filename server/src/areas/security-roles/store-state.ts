import type pg from "pg";
import { ApiFailure } from "../../ports/http.js";

/** Postgres's "no such table" and "no such column": the ONLY errors the rights loader may read as "no version 2 role". */
const MISSING_STORE = new Set(["42P01", "42703"]);

export function isMissingStore(e: unknown): boolean {
  return typeof e === "object" && e !== null && "code" in e && MISSING_STORE.has(String(e.code));
}

/**
 * A missing role store means "nobody holds a version 2 role" ONLY on a database that never had one: migration 0004 is
 * not recorded in schema_migration and no role row was ever written (a database left at 0002, as the version 1 tests
 * build it). A database that ran 0004, or holds roles (after `migrate down` of 0004, a restore, a manual drop), has
 * LOST its rights: falling back would hand every version 2 person version 1's member rights. So it fails closed:
 * the call is refused with this error, logged, at every call until the database is migrated again (nothing is kept).
 */
export async function refuseIfRolesWereLost(db: pg.Pool, cause: unknown): Promise<void> {
  const state = (await db.query<{ log: boolean; role: boolean }>(`SELECT to_regclass('schema_migration') IS NOT NULL AS log, to_regclass('role') IS NOT NULL AS role`)).rows[0];
  const ran0004 = state?.log === true && ((await db.query(`SELECT 1 FROM schema_migration WHERE id LIKE '0004%'`)).rowCount ?? 0) > 0;
  const holdsRoles = state?.role === true && ((await db.query(`SELECT 1 FROM role LIMIT 1`)).rowCount ?? 0) > 0;
  if (!ran0004 && !holdsRoles) return;
  const what = cause instanceof Error ? cause.message : String(cause);
  const why = `the version 2 role store is missing (${what}) on a database that ${ran0004 ? "ran migration 0004" : "holds roles"}: every call is refused until it is migrated again`;
  console.error(`security-roles FAIL CLOSED: ${why}`);
  throw new ApiFailure("internal", why);
}
