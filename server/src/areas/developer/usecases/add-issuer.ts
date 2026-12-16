import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { hasVerifiedDomain, insertIssuer } from "../adapters/trust-store.js";
import type { Issuer } from "../adapters/trust-store.js";
import { newV2Id } from "../domain/basics.js";

export const AddIssuerBody = z.object({ issuerUrl: z.string().max(2000), kind: z.enum(["claude", "okta", "other"]), audience: z.string().max(500).optional() }).strict();

/**
 * POST /v1/developer/issuers (addIssuer, DEV-36): an admin trusts an issuer (https only). It is `enabled` only when the
 * organisation has a verified domain (section 4.5: "Enable is off until one domain is verified"), else `disabled`.
 */
export async function addIssuer(ctx: UseCaseContext, body: z.infer<typeof AddIssuerBody>): Promise<Issuer> {
  const session = sessionOf(ctx);
  let url: URL | null = null;
  try {
    url = new URL(body.issuerUrl);
  } catch {
    url = null;
  }
  if (url === null || url.protocol !== "https:") throw new ApiFailure("invalid", "the issuer address must be https", { fields: [{ path: "/issuerUrl", problem: "https only" }] });
  const db = dbOf(ctx).pool;
  const enabled = await hasVerifiedDomain(db, session.organisationId);
  return insertIssuer(db, {
    id: newV2Id("iss"), organisationId: session.organisationId, issuerUrl: body.issuerUrl, kind: body.kind, audience: body.audience ?? null,
    addedBy: session.personId, state: enabled ? "enabled" : "disabled", addedAt: ctx.ports.clock.now(),
  });
}
