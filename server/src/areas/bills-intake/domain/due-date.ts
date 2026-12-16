/**
 * BILL-24: a bill with no due date takes its supplier's payment terms in days (vendors.md SUP-12: "only when the bill
 * carries no due date"). Calendar days on Brussels dates: issued 12 Nov 2026 + 30 days = 12 Dec 2026.
 */
export function dueFromTerms(issuedOn: string, days: number): string {
  const [y, m, d] = issuedOn.split("-").map(Number) as [number, number, number];
  const at = new Date(Date.UTC(y, m - 1, d + days));
  return at.toISOString().slice(0, 10);
}

/** The due date a draft gets: the one read, else issued date + terms, else none. */
export function dueOnOf(read: { dueOn: string | null; issuedOn: string | null }, termsDays: number | null): string | null {
  if (read.dueOn !== null) return read.dueOn;
  if (read.issuedOn === null || termsDays === null) return null;
  return dueFromTerms(read.issuedOn, termsDays);
}
