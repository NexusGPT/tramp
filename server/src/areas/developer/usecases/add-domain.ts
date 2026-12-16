import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { domainByName, insertDomain } from "../adapters/trust-store.js";
import type { Domain } from "../adapters/trust-store.js";
import { newV2Id } from "../domain/basics.js";
import { randomToken } from "../domain/secrets.js";

export const AddDomainBody = z.object({ domain: z.string().trim().toLowerCase().regex(/^(?=.{3,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/) }).strict();

/** POST /v1/developer/domains (addDomain, DEV-36): the TXT value to add to the domain's DNS; state `waiting`. */
export async function addDomain(ctx: UseCaseContext, body: z.infer<typeof AddDomainBody>): Promise<Domain> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  if ((await domainByName(db, session.organisationId, body.domain)) !== null) throw new ApiFailure("conflict", "this domain is already added");
  return insertDomain(db, {
    id: newV2Id("vdm"), organisationId: session.organisationId, domain: body.domain, txtValue: `tramp-verify=${randomToken(32).toLowerCase()}`,
    state: "waiting", verifiedAt: null, checkedAt: null,
  });
}
