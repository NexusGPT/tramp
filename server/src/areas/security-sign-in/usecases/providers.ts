import { dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import type { ProviderView } from "../stores/provider-store.js";
import { listProviderViews } from "../stores/provider-store.js";
import { domainsTaken } from "../stores/domain-store.js";

const DOMAIN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** The domains of a request: a list of distinct, well-formed domains no other provider holds. */
export async function domainsOf(ctx: UseCaseContext, value: unknown, exceptProviderId: string | null): Promise<string[]> {
  if (!Array.isArray(value) || value.length === 0 || !value.every((d) => typeof d === "string" && DOMAIN.test(d.trim().toLowerCase()))) {
    throw new ApiFailure("invalid", "domains is a list of email domains", { fields: [{ path: "/domains", problem: "a non-empty list of domains like centre-aurore.test" }] });
  }
  const domains = [...new Set(value.map((d: string) => d.trim().toLowerCase()))];
  const taken = await domainsTaken(dbOf(ctx), domains, exceptProviderId);
  if (taken.length > 0) throw new ApiFailure("invalid", `a domain belongs to one provider: ${taken.join(", ")} already has one`, { fields: [{ path: "/domains", problem: "already held" }] });
  return domains;
}

/** The provider view of one id in the session's organisation, or 404. */
export async function providerOrNotFound(ctx: UseCaseContext, providerId: string): Promise<ProviderView> {
  const view = (await listProviderViews(dbOf(ctx), sessionOf(ctx).organisationId, providerId))[0];
  if (!view) throw new ApiFailure("not_found", "no such provider");
  return view;
}

/** GET /v1/security/providers (listProviders, SEC-04, manage_security): the providers with their domains. */
export async function listProviders(ctx: UseCaseContext): Promise<{ providers: ProviderView[] }> {
  return { providers: await listProviderViews(dbOf(ctx), sessionOf(ctx).organisationId) };
}
