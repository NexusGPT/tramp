import { dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { disconnectProvider, listProviderViews } from "../stores/provider-store.js";
import { readSecuritySetting } from "../stores/settings-store.js";
import { providerOrNotFound } from "./providers.js";

/**
 * DELETE /v1/security/providers/{providerId} (removeProvider, SEC-04, H18): disconnects the provider and frees its
 * domains. Removing the last active SAML provider while a role signs in ONLY by SAML is refused (conflict), with the
 * roles named: the last way in never disappears.
 */
export async function removeProvider(ctx: UseCaseContext, providerId: string): Promise<{ id: string; state: "disconnected" }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const provider = await providerOrNotFound(ctx, providerId);
  const others = (await listProviderViews(db, session.organisationId)).filter((p) => p.id !== providerId && p.kind === "saml" && p.state === "active");
  if (provider.kind === "saml" && provider.state === "active" && others.length === 0) {
    const methods = (await readSecuritySetting(db, session.organisationId)).methodsByRole ?? {};
    const samlOnly = Object.entries(methods).filter(([, m]) => m !== undefined && m.length > 0 && m.every((x) => x === "saml")).map(([role]) => role);
    if (samlOnly.length > 0) throw new ApiFailure("conflict", `${samlOnly.join(", ")} signs in only by SAML: give it another method first`);
  }
  await disconnectProvider(db, session.organisationId, providerId);
  return { id: providerId, state: "disconnected" };
}
