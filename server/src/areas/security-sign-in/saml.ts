import { createHash } from "node:crypto";
import { InMemoryCacheProvider, SAML, ValidateInResponseTo } from "@node-saml/node-saml";

/**
 * SAML through @node-saml/node-saml (5.2.0): tramp is the service provider; the library checks the signatures, the
 * audience, the times and that each answer answers a request tramp made (InResponseTo, H9). Nothing here verifies a
 * signature by hand. The request ids live in one in-memory cache: a copy running on two machines needs a shared
 * cache (CacheProvider over the database), noted in the handoff.
 */
export interface IdpMetadata {
  entityId: string;
  ssoUrl: string;
  certificatePem: string;
}

const CACHE = new InMemoryCacheProvider({ keyExpirationPeriodMs: 10 * 60_000 });

/** Reads what tramp needs from an IdP metadata file. An admin supplies it; its signature is not needed to READ it. */
export function parseIdpMetadata(xml: string): IdpMetadata | null {
  const entityId = /<(?:\w+:)?EntityDescriptor\b[^>]*\bentityID="([^"]+)"/.exec(xml)?.[1];
  const sso = /<(?:\w+:)?SingleSignOnService\b[^>]*\bBinding="urn:oasis:names:tc:SAML:2\.0:bindings:HTTP-Redirect"[^>]*\bLocation="([^"]+)"/.exec(xml)?.[1] ??
    /<(?:\w+:)?SingleSignOnService\b[^>]*\bLocation="([^"]+)"/.exec(xml)?.[1];
  const cert = /<(?:\w+:)?X509Certificate>\s*([A-Za-z0-9+/=\s]+?)\s*<\/(?:\w+:)?X509Certificate>/.exec(xml)?.[1]?.replace(/\s+/g, "");
  if (!entityId || !sso || !cert) return null;
  const lines = cert.match(/.{1,64}/g) ?? [];
  return { entityId, ssoUrl: sso, certificatePem: `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----\n` };
}

/** SHA-256 of the certificate's DER bytes, hex (identity_provider.certificate_sha256). */
export function certificateSha256(pem: string): string {
  const der = Buffer.from(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""), "base64");
  return createHash("sha256").update(der).digest("hex");
}

export function spUrls(publicUrl: string | undefined, providerId: string): { entityId: string; acs: string } {
  const base = (publicUrl ?? "http://localhost:3000").replace(/\/$/, "");
  return { entityId: `${base}/v1/auth/saml/${providerId}/metadata`, acs: `${base}/v1/auth/saml/${providerId}/acs` };
}

export function samlFor(input: { publicUrl: string | undefined; providerId: string; idp: IdpMetadata }): SAML {
  const sp = spUrls(input.publicUrl, input.providerId);
  return new SAML({
    issuer: sp.entityId,
    callbackUrl: sp.acs,
    entryPoint: input.idp.ssoUrl,
    idpIssuer: input.idp.entityId,
    idpCert: input.idp.certificatePem,
    audience: sp.entityId,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    validateInResponseTo: ValidateInResponseTo.always,
    cacheProvider: CACHE,
    acceptedClockSkewMs: 60_000,
    disableRequestedAuthnContext: true,
  });
}
