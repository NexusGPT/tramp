import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { DnsTxt } from "../adapters/dns-txt.js";
import { getDomain, saveDomainCheck } from "../adapters/trust-store.js";
import type { Domain } from "../adapters/trust-store.js";

/**
 * POST /v1/developer/domains/{domainId}/check (checkDomain, DEV-36): reads the domain's TXT records; the exact value
 * tramp gave verifies it. No record keeps it `waiting` (checked_at written); a DNS failure answers `upstream_down`.
 */
export async function checkDomain(ctx: UseCaseContext, dns: DnsTxt, domainId: string): Promise<Domain> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  const domain = await getDomain(db, session.organisationId, domainId);
  if (domain === null) throw new ApiFailure("not_found", "not found");
  let records: string[];
  try {
    records = await dns.txt(domain.domain);
  } catch (error) {
    throw new ApiFailure("upstream_down", `DNS lookup of ${domain.domain} failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  const now = ctx.ports.clock.now();
  const found = records.includes(domain.txtValue);
  return saveDomainCheck(db, { organisationId: domain.organisationId, id: domain.id, state: found || domain.state === "verified" ? "verified" : "waiting", verifiedAt: found && domain.verifiedAt === null ? now : domain.verifiedAt, checkedAt: now });
}
