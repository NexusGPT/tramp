import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getApp } from "../adapters/dev-app-store.js";
import { saveListing as saveStored } from "../adapters/directory-store.js";
import type { Listing } from "../adapters/directory-store.js";
import { newV2Id } from "../domain/basics.js";

export const SaveListingBody = z
  .object({
    stage: z.enum(["build", "production", "beta", "listing", "listed"]),
    category: z.string().max(80).optional(),
    description: z.string().max(4000).optional(),
    priceText: z.string().max(200).optional(),
    securityProof: z.array(z.enum(["soc2_type2", "iso27001", "pci", "pen_test"])).default([]),
    policyUrl: z.url().max(2000).optional(),
    contact: z.email().optional(),
  })
  .strict();

/** PUT /v1/developer/apps/{appId}/listing (saveListing, DEV-46): an application without a security contact cannot reach `listing`. */
export async function saveListing(ctx: UseCaseContext, appId: string, body: z.infer<typeof SaveListingBody>): Promise<Listing> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  if ((await getApp(db, session.organisationId, appId)) === null) throw new ApiFailure("not_found", "not found");
  if ((body.stage === "listing" || body.stage === "listed") && !body.contact) {
    throw new ApiFailure("invalid", "a listing needs a security contact", { fields: [{ path: "/contact", problem: "required for the listing stage" }] });
  }
  return saveStored(db, {
    id: newV2Id("lsg"), organisationId: session.organisationId, appId, stage: body.stage, category: body.category ?? null, description: body.description ?? null,
    priceText: body.priceText ?? null, securityProof: body.securityProof, securityPolicyUrl: body.policyUrl ?? null, securityContactEmail: body.contact ?? null,
  });
}
