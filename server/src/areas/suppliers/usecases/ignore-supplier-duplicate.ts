import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getDuplicate, setDuplicateState } from "../adapters/duplicate-store.js";
import type { Deps } from "./deps.js";

/** POST /v1/supplier-duplicates/{duplicateId}/ignore (SUP-21): the pair is not the same supplier; it is never proposed again. */
export async function ignoreSupplierDuplicate(d: Deps, duplicateId: string): Promise<Record<string, unknown>> {
  const { pool } = d.db;
  const dup = await getDuplicate(pool, d.session.organisationId, duplicateId);
  if (dup === null) throw notFound();
  if (!(await setDuplicateState(pool, d.session.organisationId, duplicateId, "ignored"))) throw new ApiFailure("conflict", `the duplicate is already ${dup.state}`);
  return { id: duplicateId, state: "ignored" };
}
