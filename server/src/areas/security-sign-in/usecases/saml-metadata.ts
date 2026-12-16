import { dbOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { activeSamlProvider } from "../idp-of.js";
import { samlFor } from "../saml.js";

/** GET /v1/auth/saml/{providerId}/metadata (getSamlMetadata, SEC-04): tramp's service-provider metadata, XML. */
export async function getSamlMetadata(ctx: UseCaseContext, providerId: string): Promise<string> {
  const provider = await activeSamlProvider(dbOf(ctx), ctx.ports.files, providerId);
  if (provider === null) throw new ApiFailure("not_found", "no such SAML provider");
  return samlFor({ publicUrl: ctx.env.TRAMP_PUBLIC_URL, providerId, idp: provider.idp }).generateServiceProviderMetadata(null);
}
