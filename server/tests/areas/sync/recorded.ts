import type { Fetcher } from "../../../src/adapters/accounting/http.js";
import type { EntryDraft, SoftwareLink } from "../../../src/adapters/accounting/port.js";

/**
 * Recorded replies for the connector tests (SYNC-20 and the three other softwares). No test account
 * exists yet, so each reply follows the software's DOCUMENTED answer shape (Odoo external JSON-RPC API, Exact Online REST v1,
 * Xero Accounting API 2.0, QuickBooks Online Accounting API v3); none was captured from a live account. A connector
 * that passes these is "built against the recorded shape", and stays UNPROVEN until it runs against the real software.
 */
export interface Recorded {
  method: string;
  /** Every one of these must be in the URL. */
  url: string[];
  /** Every one of these must be in the request body (JSON text). */
  body?: string[];
  status?: number;
  reply: unknown;
}

export interface Sent {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
}

/** A fetch that answers each request with the FIRST recorded reply it matches, and keeps every request it got. */
export function recordedFetch(replies: Recorded[]): { fetcher: Fetcher; sent: Sent[]; unmatched: string[] } {
  const sent: Sent[] = [];
  const unmatched: string[] = [];
  const fetcher: Fetcher = async (url, init) => {
    const body = typeof init.body === "string" ? init.body : init.body instanceof FormData ? "[form]" : init.body ? "[bytes]" : "";
    sent.push({ method: init.method, url, headers: init.headers, body });
    const hit = replies.find((r) => r.method === init.method && r.url.every((u) => url.includes(u)) && (r.body ?? []).every((b) => body.includes(b)));
    if (!hit) {
      unmatched.push(`${init.method} ${url} ${body.slice(0, 200)}`);
      return new Response(JSON.stringify({ error: "no recorded reply" }), { status: 599 });
    }
    return new Response(JSON.stringify(hit.reply), { status: hit.status ?? 200, headers: { "content-type": "application/json" } });
  };
  return { fetcher, sent, unmatched };
}

/** The Garage Nordique payment as the sync area builds it: €1,731.40 on account 6120, paid from the bank account. */
export function garageEntry(accountRef: string, counterRef: string, journalRef: string | null): EntryDraft {
  return {
    entryKind: "journal_entry",
    reference: "tramp mv_gn20261017",
    date: "2026-10-17",
    currency: "EUR",
    amount: "1731.40",
    direction: "out",
    partnerName: "Garage Nordique",
    memo: "Garage Nordique · FA-2026-1017",
    journalRef,
    counterAccountRef: counterRef,
    lines: [{ amount: "1731.40", accountRef, memo: null, subjectId: "mv_gn20261017" }],
  };
}

export function linkOf(provider: SoftwareLink["provider"], remoteCompanyId: string | null, baseUrl: string | null, credential: Record<string, string>): SoftwareLink {
  return { connectionId: "con_recorded0001", provider, remoteCompanyId, baseUrl, credential: JSON.stringify(credential) };
}

/** Odoo's JSON-RPC envelope around a result. */
export const rpcResult = (result: unknown) => ({ jsonrpc: "2.0", id: 1, result });
