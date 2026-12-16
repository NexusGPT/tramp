import { randomBody } from "../../../core/ids.js";
import { ApiFailure } from "../../../ports/http.js";

/**
 * Every store call of this area goes through here. A store the area file defines but the database does not hold yet
 * (Postgres 42P01 undefined table, 42703 undefined column) answers 501 not_built NAMING the store, never an empty
 * list, a 404 or a 409 that hides the gap (lead's rule of 15 Dec). Any other database error passes through as is.
 */
export async function storeCall<T>(store: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code === "42P01" || code === "42703") {
      throw new ApiFailure("not_built", `the store ${store} has no table or column yet (docs/spec/security-roles.md section 5; contract-fix-v2 generates it): ${(error as Error).message}`);
    }
    throw error;
  }
}

/** A new id with its prefix (docs/CONTRACT.md "Ids"): 20 random lowercase letters or digits. */
export function idWith(prefix: string): string {
  return `${prefix}_${randomBody(20)}`;
}

/** A timestamptz read back as an ISO instant. */
export function iso(value: Date | string | null): string | null {
  if (value === null) return null;
  return (value instanceof Date ? value : new Date(value)).toISOString();
}
