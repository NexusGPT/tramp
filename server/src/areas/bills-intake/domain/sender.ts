/**
 * BILL-03: the sender filter of `intake_setting` (bill-pay.md:403). `known`: a supplier's email or one of its email
 * domains; `people_only`: a person of the organisation; `anyone`: every sender. A sender the mailbox could not
 * authenticate (SPF or DKIM fail, DMARC fail) is refused whatever the filter: a forged mail makes no draft.
 */
export type SenderFilter = "known" | "people_only" | "anyone";

/** The address part of `Name <a@b.c>` or `a@b.c`, lower case. */
export function bareAddress(value: string): string {
  const inBrackets = /<([^<>]+)>/.exec(value);
  return (inBrackets?.[1] ?? value).trim().toLowerCase();
}

export function authenticationFailed(results: string | null): boolean {
  if (results === null) return false;
  return /\b(dmarc|spf|dkim)=(fail|softfail|permerror)\b/i.test(results);
}

export function senderAllowed(
  filter: SenderFilter,
  from: string,
  known: { supplierEmails: readonly string[]; supplierDomains: readonly string[]; personEmails: readonly string[] },
): boolean {
  const address = bareAddress(from);
  const domain = address.slice(address.lastIndexOf("@") + 1);
  const lower = (xs: readonly string[]) => xs.map((x) => x.trim().toLowerCase());
  if (filter === "anyone") return true;
  if (filter === "people_only") return lower(known.personEmails).includes(address);
  return lower(known.supplierEmails).includes(address) || lower(known.supplierDomains).includes(domain) || lower(known.personEmails).includes(address);
}
