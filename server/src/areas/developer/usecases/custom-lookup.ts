import type pg from "pg";
import type { Session } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { tableByName } from "../adapters/custom-schema-store.js";
import type { CustomTable } from "../adapters/custom-schema-store.js";
import { scopeTestOf } from "../adapters/custom-row-store.js";
import { NATIVE_TABLES } from "../domain/custom.js";

type Db = Pick<pg.Pool | pg.PoolClient, "query">;

/** The organisation's custom table named `apiName`, or 404 (a table of another organisation is the same 404). */
export async function requireTable(db: Db, organisationId: string, apiName: string, lock = false): Promise<CustomTable> {
  const table = await tableByName(db, organisationId, apiName, lock);
  if (table === null) throw new ApiFailure("not_found", "not found");
  return table;
}

/**
 * True when the native record `id` of `nativeTable` belongs to the organisation and lies in the session's scope
 * (section 9: a custom value never reaches a person who cannot see its record). An out-of-scope record is `not_found`.
 */
export async function nativeRecordVisible(db: Db, session: Session, nativeTable: string, id: string): Promise<boolean> {
  if (!NATIVE_TABLES.includes(nativeTable)) return false;
  const exists = await db.query(`SELECT 1 FROM ${nativeTable} WHERE id = $1 AND organisation_id = $2`, [id, session.organisationId]).catch(() => ({ rowCount: 0 }));
  if (exists.rowCount !== 1) return false;
  const test = scopeTestOf(nativeTable);
  if (test === null) return true;
  return (await db.query(`SELECT 1 FROM (SELECT $1::text AS native_record_id, $2::text AS organisation) x WHERE ${test}`, [id, session.organisationId, session.entityIds])).rowCount === 1;
}
