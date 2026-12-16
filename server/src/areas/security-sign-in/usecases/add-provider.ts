import { dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { certificateSha256, parseIdpMetadata } from "../saml.js";
import { newToken } from "../secret-box.js";
import type { ProviderView } from "../stores/provider-store.js";
import { insertProvider } from "../stores/provider-store.js";
import { setDomains } from "../stores/domain-store.js";
import { idWith } from "../stores/store-call.js";
import { domainsOf, providerOrNotFound } from "./providers.js";

const PRESETS = ["entra", "okta", "onelogin", "jumpcloud", "other"] as const;

/** The metadata text: the file's content, or the address's answer (10 seconds; the real answer in any refusal). */
async function metadataXml(body: Record<string, unknown>): Promise<{ xml: string; url: string | null }> {
  if (typeof body["metadataXml"] === "string" && body["metadataXml"].length > 0) return { xml: body["metadataXml"], url: null };
  const url = body["metadataUrl"];
  if (typeof url !== "string" || !/^https:\/\//.test(url)) throw new ApiFailure("invalid", "metadataXml or an https metadataUrl is needed", { fields: [{ path: "/metadataUrl", problem: "an https address, or send metadataXml" }] });
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  } catch (error) {
    throw new ApiFailure("invalid", `the metadata address did not answer: ${(error as Error).message}`);
  }
  const text = await res.text();
  if (!res.ok) throw new ApiFailure("invalid", `the metadata address answered ${res.status}: ${text.slice(0, 200)}`);
  return { xml: text, url };
}

/**
 * POST /v1/security/providers (addProvider, SEC-04, manage_security): a SAML provider from its metadata (file or
 * address) and its email domains. Metadata that does not parse is `invalid`. Each domain starts unverified with its
 * DNS token: SAML for it stays off until the record is found (SEC-06). The metadata file goes to the files store.
 */
export async function addProvider(ctx: UseCaseContext, body: Record<string, unknown>): Promise<ProviderView> {
  const session = sessionOf(ctx);
  const name = typeof body["name"] === "string" ? body["name"].trim() : "";
  if (name.length < 1 || name.length > 80) throw new ApiFailure("invalid", "a provider name of 1 to 80 characters", { fields: [{ path: "/name", problem: "1 to 80 characters" }] });
  const preset = body["preset"] === undefined || body["preset"] === null ? null : String(body["preset"]);
  if (preset !== null && !(PRESETS as readonly string[]).includes(preset)) throw new ApiFailure("invalid", `preset is one of ${PRESETS.join(", ")}`, { fields: [{ path: "/preset", problem: "unknown preset" }] });
  const domains = await domainsOf(ctx, body["domains"], null);
  const { xml, url } = await metadataXml(body);
  const idp = parseIdpMetadata(xml);
  if (idp === null) throw new ApiFailure("invalid", "the metadata does not parse: an entityID, a SingleSignOnService and an X509Certificate are needed", { fields: [{ path: "/metadataXml", problem: "not SAML IdP metadata" }] });
  const id = idWith("idp");
  const key = `security/idp/${session.organisationId}/${id}.xml`;
  await ctx.ports.files.put({ key, bytes: new TextEncoder().encode(xml), contentType: "application/samlmetadata+xml" });
  const db = dbOf(ctx);
  await insertProvider(db, { id, organisationId: session.organisationId, kind: "saml", preset, name, metadataUrl: url, metadataFileKey: key, idpEntityId: idp.entityId, certificateSha256: certificateSha256(idp.certificatePem), now: ctx.ports.clock.now() });
  await setDomains(db, { organisationId: session.organisationId, providerId: id, domains, newDnsToken: newToken });
  return providerOrNotFound(ctx, id);
}
