import { ApiFailure } from "../../../ports/http.js";
import { categoryNamed, insertCategory, listCategories } from "../adapters/catalog-store.js";
import { newV2Id, parseOr400 } from "../domain/basics.js";
import { CategoryBody } from "../domain/schemas.js";
import type { Deps } from "./deps.js";

/** GET /v1/supplier-categories (SUP-02): the organisation's categories, by name. */
export async function listSupplierCategories(d: Deps): Promise<Record<string, unknown>> {
  return { categories: await listCategories(d.db.pool, d.session.organisationId) };
}

/** POST /v1/supplier-categories (SUP-02), right `change_rules`: a category; a name already used answers `conflict`. */
export async function createSupplierCategory(d: Deps, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(CategoryBody, body);
  const { pool } = d.db;
  const same = await categoryNamed(pool, d.session.organisationId, b.name);
  if (same !== null) throw new ApiFailure("conflict", `a category with this name exists: ${same}`);
  const id = newV2Id("scat");
  await insertCategory(pool, { id, organisationId: d.session.organisationId, name: b.name });
  return { id, category: { id, name: b.name } };
}
