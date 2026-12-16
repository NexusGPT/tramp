export interface ClientRow { id: string; person_id: string; kind: string; browser: string | null; version: string; managed: boolean; fetch_receipts: boolean; record_sites: boolean; last_seen_at: Date; created_at: Date; person_name?: string }

export const CLIENT_SELECT = `SELECT ci.id, ci.person_id, ci.kind, ci.browser, ci.version, ci.managed, ci.fetch_receipts, ci.record_sites, ci.last_seen_at, ci.created_at, p.name AS person_name
  FROM client_install ci JOIN person p ON p.id = ci.person_id AND p.organisation_id = ci.organisation_id`;

/** The answer of every client request (the `client_install` record, extension.md section 5). */
export function clientView(r: ClientRow) {
  return {
    id: r.id, personId: r.person_id, personName: r.person_name ?? null, kind: r.kind, browser: r.browser, version: r.version, managed: r.managed,
    fetchReceipts: r.fetch_receipts, recordSites: r.record_sites, lastSeenAt: r.last_seen_at.toISOString(), createdAt: r.created_at.toISOString(),
  };
}

