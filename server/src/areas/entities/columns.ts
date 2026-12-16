
import type pg from "pg";

/**
 * The 5.2 columns of the entity table (migration 0004) and the field each one holds. One map, read by the entity read,
 * the update and the import, so a field name and its column are written once.
 */
export const ENTITY_FIELDS = {
  legalName: "legal_name",
  tradeName: "trade_name",
  description: "description",
  country: "country",
  enterpriseNumber: "enterprise_number",
  vatNumber: "vat_number",
  address: "address",
  yearFounded: "year_founded",
  website: "website",
  parentEntityId: "parent_entity_id",
  ownership: "ownership",
  isPrimary: "is_primary",
  homeCurrency: "home_currency",
  allowedCurrencies: "allowed_currencies",
  payingAccounts: "paying_accounts",
} as const;
export type EntityField = keyof typeof ENTITY_FIELDS;

const isEntityField = (k: string): k is EntityField => k in ENTITY_FIELDS;
/** The 5.2 field names, in the order of the spec's table. */
export const ENTITY_FIELD_NAMES: readonly EntityField[] = Object.keys(ENTITY_FIELDS).filter(isEntityField);

/** multi-entity.md constants ENTITY_COUNTRY and ENTITY_HOME_CURRENCY, and REPORTING_CURRENCY. */
export const ENTITY_COUNTRY = "BE";
export const ENTITY_HOME_CURRENCY = "EUR";
export const REPORTING_CURRENCY = "EUR";

const seen = new WeakMap<object, Map<string, Promise<boolean>>>();
/**
 * True when `table.column` exists on this pool's database, asked once per pool (the form of core/document-hash.ts).
 * Version 1's tests run on a database at 0002 or 0003; the version 1 files this part holds (duplicates, document
 * check, To do) and its jobs read the 0003 and 0004 columns only where they exist, and behave as version 1 elsewhere.
 */
export function hasColumn(pool: Pick<pg.Pool, "query"> | pg.PoolClient, table: string, column: string): Promise<boolean> {
  const byPool = seen.get(pool) ?? new Map<string, Promise<boolean>>();
  seen.set(pool, byPool);
  const key = `${table}.${column}`;
  let found = byPool.get(key);
  if (found === undefined) {
    found = pool
      .query<{ n: string }>(`SELECT count(*)::text AS n FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`, [table, column])
      .then((r) => Number(r.rows[0]?.n ?? 0) === 1);
    found.catch(() => byPool.delete(key));
    byPool.set(key, found);
  }
  return found;
}
