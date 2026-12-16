import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { listIssuers as listStored } from "../adapters/trust-store.js";
import type { Issuer } from "../adapters/trust-store.js";

/** GET /v1/developer/issuers (listIssuers, DEV-36): the organisation's trusted issuers, oldest first. */
export async function listIssuers(ctx: UseCaseContext): Promise<{ items: Issuer[] }> {
  return { items: await listStored(dbOf(ctx).pool, sessionOf(ctx).organisationId) };
}
