import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { readEntity } from "./entity-read.js";
import type { EntityView } from "./entity-view.js";

/**
 * GET /v1/entities/{entityId} (getEntity): the entity (5.2) and its bank accounts with their currency. The core has
 * already answered 404 for an entity outside the caller's scope; the read filters on it again (same not_found body).
 */
export async function getEntity(ctx: UseCaseContext, entityId: string): Promise<EntityView> {
  return readEntity(dbOf(ctx).pool, sessionOf(ctx), entityId);
}
