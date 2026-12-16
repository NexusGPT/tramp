import type { CoreDatabase } from "../../../core/index.js";
import { idWith, iso, storeCall } from "./store-call.js";

/** email_domain (dom_): a provider's email domains and their DNS check (SEC-06). A domain belongs to one provider. */
type DomainRow = { id: string; domain: string; provider_id: string; verified_at: Date | null; dns_token: string | null };

/** The organisation that holds a domain already, if any (a domain belongs to one provider across every copy's orgs). */
export async function domainsTaken(db: CoreDatabase, domains: string[], exceptProviderId: string | null): Promise<string[]> {
  return storeCall("email_domain", async () =>
    (
      await db.pool.query<{ domain: string }>(`SELECT domain FROM email_domain WHERE lower(domain) = ANY($1::text[]) AND ($2::text IS NULL OR provider_id <> $2)`, [
        domains.map((d) => d.toLowerCase()),
        exceptProviderId,
      ])
    ).rows.map((r) => r.domain),
  );
}

/** Replaces the domains of a provider: kept ones keep their check, new ones start unverified with a DNS token. */
export async function setDomains(db: CoreDatabase, input: { organisationId: string; providerId: string; domains: string[]; newDnsToken: () => string }): Promise<void> {
  await storeCall("email_domain", async () => {
    const wanted = new Set(input.domains.map((d) => d.toLowerCase()));
    const have = (await db.pool.query<{ id: string; domain: string }>(`SELECT id, domain FROM email_domain WHERE organisation_id = $1 AND provider_id = $2`, [input.organisationId, input.providerId])).rows;
    for (const d of have) if (!wanted.has(d.domain)) await db.pool.query(`DELETE FROM email_domain WHERE id = $1`, [d.id]);
    for (const d of wanted) {
      if (have.some((h) => h.domain === d)) continue;
      await db.pool.query(`INSERT INTO email_domain (id, organisation_id, domain, provider_id, dns_token, verified_at, last_checked_at) VALUES ($1, $2, $3, $4, $5, NULL, NULL)`, [
        idWith("dom"),
        input.organisationId,
        d,
        input.providerId,
        input.newDnsToken(),
      ]);
    }
  });
}

export async function domainRow(db: CoreDatabase, organisationId: string, domainId: string): Promise<DomainRow | null> {
  return storeCall("email_domain", async () => (await db.pool.query<DomainRow>(`SELECT id, domain, provider_id, verified_at, dns_token FROM email_domain WHERE id = $1 AND organisation_id = $2`, [domainId, organisationId])).rows[0] ?? null);
}

export async function markDomainChecked(db: CoreDatabase, domainId: string, input: { verified: boolean; now: string }): Promise<void> {
  await storeCall("email_domain", () =>
    db.pool.query(`UPDATE email_domain SET last_checked_at = $2, verified_at = CASE WHEN $3 THEN coalesce(verified_at, $2) ELSE NULL END WHERE id = $1`, [domainId, input.now, input.verified]),
  );
}

/** The ACTIVE SAML provider and verified domain an email's domain signs in through, or null. */
export async function samlRouteOfEmail(db: CoreDatabase, email: string): Promise<{ providerId: string; organisationId: string; verified: boolean } | null> {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  return storeCall("email_domain", async () => {
    const r = (
      await db.pool.query<{ provider_id: string; organisation_id: string; verified_at: Date | null }>(
        `SELECT d.provider_id, d.organisation_id, d.verified_at FROM email_domain d JOIN identity_provider p ON p.id = d.provider_id
         WHERE lower(d.domain) = $1 AND p.state = 'active' AND p.kind = 'saml' LIMIT 1`,
        [domain],
      )
    ).rows[0];
    return r ? { providerId: r.provider_id, organisationId: r.organisation_id, verified: iso(r.verified_at) !== null } : null;
  });
}
