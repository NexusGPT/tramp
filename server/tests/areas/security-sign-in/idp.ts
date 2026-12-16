/**
 * A fake SAML identity provider for the tests: its own RSA key and certificate (made by openssl in a temp folder),
 * its metadata, and answers signed with xml-crypto (the signing side of the library @node-saml/node-saml checks
 * with). `forge` signs with ANOTHER key: the certificate in the metadata does not match.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { SignedXml } from "xml-crypto";

export interface FakeIdp {
  entityId: string;
  metadataXml: string;
  /** The ID of the request in a redirect URL tramp made (its SAMLRequest parameter). */
  requestIdOf(redirectUrl: string): string;
  /** `ageMs` moves the assertion's times back (an expired answer); `issuer` answers as another provider. */
  answer(input: { email: string; inResponseTo: string; acs: string; audience: string; forge?: boolean; issuer?: string; ageMs?: number }): string;
  close(): void;
}

function keyPair(dir: string, name: string): { key: string; cert: string } {
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-subj", `/CN=${name}`, "-days", "2", "-keyout", join(dir, `${name}.key`), "-out", join(dir, `${name}.crt`)], { stdio: "pipe" });
  return { key: readFileSync(join(dir, `${name}.key`), "utf8"), cert: readFileSync(join(dir, `${name}.crt`), "utf8") };
}

const certBody = (pem: string) => pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");

export function fakeIdp(entityId = "https://idp.example/saml"): FakeIdp {
  const dir = mkdtempSync(join(tmpdir(), "tramp-idp-"));
  const real = keyPair(dir, "idp");
  const other = keyPair(dir, "forger");
  const metadataXml = `<?xml version="1.0"?>
<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${entityId}">
  <md:IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <md:KeyDescriptor use="signing"><ds:KeyInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:X509Data><ds:X509Certificate>${certBody(real.cert)}</ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor>
    <md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="https://idp.example/sso"/>
  </md:IDPSSODescriptor>
</md:EntityDescriptor>`;
  return {
    entityId,
    metadataXml,
    requestIdOf(redirectUrl) {
      const request = inflateRawSync(Buffer.from(new URL(redirectUrl).searchParams.get("SAMLRequest") ?? "", "base64")).toString("utf8");
      return /\bID="([^"]+)"/.exec(request)?.[1] ?? "";
    },
    answer({ email, inResponseTo, acs, audience, forge, issuer, ageMs }) {
      const from = issuer ?? entityId;
      const now = new Date(Date.now() - (ageMs ?? 0));
      const t = (ms: number) => new Date(now.getTime() + ms).toISOString();
      const xml = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_r${Date.now()}" Version="2.0" IssueInstant="${t(0)}" Destination="${acs}" InResponseTo="${inResponseTo}"><saml:Issuer>${from}</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status><saml:Assertion ID="_a${Date.now()}" Version="2.0" IssueInstant="${t(0)}"><saml:Issuer>${from}</saml:Issuer><saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${email}</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData InResponseTo="${inResponseTo}" NotOnOrAfter="${t(300_000)}" Recipient="${acs}"/></saml:SubjectConfirmation></saml:Subject><saml:Conditions NotBefore="${t(-60_000)}" NotOnOrAfter="${t(300_000)}"><saml:AudienceRestriction><saml:Audience>${audience}</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AuthnStatement AuthnInstant="${t(0)}"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement></saml:Assertion></samlp:Response>`;
      const signer = forge ? other : real;
      const sig = new SignedXml({ privateKey: signer.key, publicCert: signer.cert, signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256", canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#" });
      sig.addReference({ xpath: "//*[local-name(.)='Assertion']", transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/2001/10/xml-exc-c14n#"], digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256" });
      sig.computeSignature(xml, { location: { reference: "//*[local-name(.)='Assertion']/*[local-name(.)='Issuer']", action: "after" } });
      return Buffer.from(sig.getSignedXml()).toString("base64");
    },
    close: () => rmSync(dir, { recursive: true, force: true }),
  };
}
