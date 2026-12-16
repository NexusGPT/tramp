import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { readImport } from "./import-store.js";
import type { ImportView } from "./import-store.js";

/** GET /v1/entity-imports/{importId} (getEntityImport): the import with its rows and each row's problems. */
export async function getEntityImport(ctx: UseCaseContext, importId: string): Promise<ImportView> {
  return readImport(dbOf(ctx).pool, sessionOf(ctx), importId);
}
