import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { newToken } from "../secret-box.js";
import type { ProviderView } from "../stores/provider-store.js";
import { setDomains } from "../stores/domain-store.js";
import { domainsOf, providerOrNotFound } from "./providers.js";

/** PATCH /v1/security/providers/{providerId} (updateProvider, SEC-04): its domains; a new one starts unverified. */
export async function updateProvider(ctx: UseCaseContext, providerId: string, body: Record<string, unknown>): Promise<ProviderView> {
  await providerOrNotFound(ctx, providerId);
  const domains = await domainsOf(ctx, body["domains"], providerId);
  await setDomains(dbOf(ctx), { organisationId: sessionOf(ctx).organisationId, providerId, domains, newDnsToken: newToken });
  return providerOrNotFound(ctx, providerId);
}
