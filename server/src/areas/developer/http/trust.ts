import { ctxOf } from "../../../core/index.js";
import type { RouteRegistrar } from "../../../ports/index.js";
import { systemDnsTxt } from "../adapters/dns-txt.js";
import { parseOr400 } from "../domain/basics.js";
import { addDomain, AddDomainBody } from "../usecases/add-domain.js";
import { addIssuer, AddIssuerBody } from "../usecases/add-issuer.js";
import { allowRedirect, AllowRedirectBody } from "../usecases/allow-redirect.js";
import { checkDomain } from "../usecases/check-domain.js";
import { listIssuers } from "../usecases/list-issuers.js";
import { removeIssuer } from "../usecases/remove-issuer.js";
import { whenTables, withStatus } from "./gate.js";

/** Section 6.2, trust: issuers and domains (DEV-36), the redirect allowlist (DEV-32). */
export function serveTrust(r: RouteRegistrar): void {
  r.serve("GET /v1/developer/issuers", whenTables(["trusted_issuer"], async (q) => listIssuers(ctxOf(q))));
  r.serve("POST /v1/developer/issuers", withStatus(201, whenTables(["trusted_issuer", "verified_domain"], async (q) => addIssuer(ctxOf(q), parseOr400(AddIssuerBody, q.body)))));
  r.serve("DELETE /v1/developer/issuers/{issuerId}", whenTables(["trusted_issuer"], async (q) => removeIssuer(ctxOf(q), (q.params as { issuerId: string }).issuerId)));
  r.serve("POST /v1/developer/redirects", async (q) => allowRedirect(ctxOf(q), parseOr400(AllowRedirectBody, q.body).uri));
  r.serve("POST /v1/developer/domains", withStatus(201, whenTables(["verified_domain"], async (q) => addDomain(ctxOf(q), parseOr400(AddDomainBody, q.body)))));
  r.serve("POST /v1/developer/domains/{domainId}/check", whenTables(["verified_domain"], async (q) => checkDomain(ctxOf(q), systemDnsTxt, (q.params as { domainId: string }).domainId)));
}
