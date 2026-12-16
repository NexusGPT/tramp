import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { deleteIssuer } from "../adapters/trust-store.js";

/** DELETE /v1/developer/issuers/{issuerId} (removeIssuer, DEV-36): the issuer is trusted no more. */
export async function removeIssuer(ctx: UseCaseContext, issuerId: string): Promise<Record<string, never>> {
  if (!(await deleteIssuer(dbOf(ctx).pool, sessionOf(ctx).organisationId, issuerId))) throw new ApiFailure("not_found", "not found");
  return {};
}
