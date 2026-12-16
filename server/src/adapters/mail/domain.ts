import { ApiFailure } from "../../ports/index.js";

/**
 * A supplier email domain as stored on the supplier (`emailDomains`, e.g. `garagenordique.test`).
 * Strict on purpose: the domain is put inside a mailbox search query, so anything beyond letters, digits,
 * dots and hyphens is refused before it reaches the query.
 */
const DOMAIN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function supplierDomain(raw: string): string {
  const domain = raw.trim().toLowerCase().replace(/^@/, "");
  if (!DOMAIN.test(domain)) {
    throw new ApiFailure("invalid", "the supplier email domain is not a domain", {
      fields: [{ path: "domain", problem: "letters, digits, dots and hyphens only, e.g. garagenordique.test" }],
    });
  }
  return domain;
}

/**
 * True when the sender address belongs to the supplier domain: the domain itself or one of its sub-domains.
 * `billing@notgaragenordique.test` does NOT belong to `garagenordique.test`.
 */
export function senderBelongsTo(address: string, domain: string): boolean {
  const at = address.lastIndexOf("@");
  if (at < 0) return false;
  const host = address.slice(at + 1).trim().toLowerCase();
  return host === domain || host.endsWith(`.${domain}`);
}
