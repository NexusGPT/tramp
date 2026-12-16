import { dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { signInDeps } from "../deps.js";
import { domainRow, markDomainChecked } from "../stores/domain-store.js";

/** The DNS name and value an admin publishes (SEC-06). */
export const dnsRecordOf = (domain: string, token: string) => ({ name: `_tramp-challenge.${domain}`, value: `tramp-verification=${token}` });

/**
 * POST /v1/security/domains/{domainId}/check (checkSecurityDomain, SEC-06): reads the domain's TXT record. Found:
 * verified. A name with no record (ENOTFOUND, ENODATA): not verified, and SAML for it stays off. Any other DNS failure
 * (a timeout, a refused query) answers upstream_down with the resolver's own words.
 */
export async function checkSecurityDomain(ctx: UseCaseContext, domainId: string): Promise<{ id: string; domain: string; verified: boolean; record: { name: string; value: string } }> {
  const db = dbOf(ctx);
  const row = await domainRow(db, sessionOf(ctx).organisationId, domainId);
  if (row === null) throw new ApiFailure("not_found", "no such domain");
  const record = dnsRecordOf(row.domain, row.dns_token ?? "");
  let values: string[];
  try {
    values = await signInDeps().txtOf(record.name);
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code !== "ENOTFOUND" && code !== "ENODATA") throw new ApiFailure("upstream_down", `DNS did not answer for ${record.name}: ${(error as Error).message}`);
    values = [];
  }
  const verified = row.dns_token !== null && values.includes(record.value);
  await markDomainChecked(db, domainId, { verified, now: ctx.ports.clock.now() });
  return { id: domainId, domain: row.domain, verified, record };
}
