import type { Fetcher } from "../../../../src/adapters/accounting/http.js";

/**
 * FAKE servers of Exact Online (REST v1, OData answers), Xero (Accounting API 2.0) and QuickBooks Online (API v3) for
 * the connector tests, each over an in-memory company, as each vendor's documentation describes the calls the
 * connectors make. No real account, no sign-up, no network. Each checks its token (and Xero its tenant), keeps the
 * entries of each company apart, and can lose its answer AFTER writing an entry.
 */
export interface RestFake {
  fetcher: Fetcher;
  /** Entries written, with the company they were written in. */
  entries: Array<Record<string, unknown> & { company: string }>;
  dropNextWriteAnswer(): void;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const lost = () => {
  throw new Error("connection reset after the entry was written");
};

function base(token: string) {
  const entries: RestFake["entries"] = [];
  let drop = false;
  const auth = (h: Record<string, string>) => h.authorization === `Bearer ${token}`;
  const write = (e: Record<string, unknown> & { company: string }) => {
    entries.push(e);
    if (drop) {
      drop = false;
      lost();
    }
  };
  return { entries, auth, write, dropNextWriteAnswer: () => void (drop = true) };
}

/** Exact Online: divisions are companies; entries carry their lines' Description ("tramp <id>"). */
export function exactApi(o: { token: string; divisions: number[] }): RestFake {
  const b = base(o.token);
  const fetcher: Fetcher = async (url, init) => {
    if (!b.auth(init.headers)) return json({ error: { message: { value: "Unauthorized" } } }, 401);
    const u = new URL(url);
    const div = u.pathname.split("/")[3] ?? "";
    if (u.pathname.endsWith("/current/Me")) return json({ d: { results: [{ CurrentDivision: o.divisions[0] }] } });
    if (u.pathname.endsWith("/system/AllDivisions")) return json({ d: { results: o.divisions.map((d) => ({ Code: d, Description: `Division ${d}` })) } });
    if (!o.divisions.map(String).includes(div)) return json({ error: { message: { value: "Forbidden division" } } }, 403);
    if (u.pathname.endsWith("/financial/GLAccounts")) return json({ d: { results: [] } });
    if (u.pathname.endsWith("/financial/Journals")) return json({ d: { results: [] } });
    if (u.pathname.endsWith("/financialtransaction/TransactionLines")) {
      const want = /Description eq '(.*)'/.exec(u.searchParams.get("$filter") ?? "")?.[1]?.replace(/''/g, "'");
      const hit = b.entries.find((e) => e.company === div && (e.GeneralJournalEntryLines as Array<{ Description: string }>).some((l) => l.Description === want));
      return json({ d: { results: hit ? [{ EntryID: hit.EntryID }] : [] } });
    }
    if (u.pathname.endsWith("/GeneralJournalEntries") && init.method === "POST") {
      const EntryID = `guid-${div}-${b.entries.length + 1}`;
      b.write({ ...JSON.parse(String(init.body)), EntryID, company: div });
      return json({ d: { EntryID } }, 201);
    }
    const id = /GeneralJournalEntries\(guid'(.*)'\)/.exec(decodeURIComponent(u.pathname))?.[1];
    if (id !== undefined) return b.entries.some((e) => e.EntryID === id && e.company === div) ? json({ d: { EntryID: id } }) : json({ error: { message: { value: "Not found" } } }, 404);
    return json({ error: { message: { value: `not served: ${u.pathname}` } } }, 404);
  };
  return { fetcher, entries: b.entries, dropNextWriteAnswer: b.dropNextWriteAnswer };
}

/** Xero: tenants are companies (header xero-tenant-id); manual journals in the tenant's base currency. */
export function xeroApi(o: { token: string; tenants: Array<{ id: string; currency: string }> }): RestFake {
  const b = base(o.token);
  const fetcher: Fetcher = async (url, init) => {
    if (!b.auth(init.headers)) return json({ Message: "Unauthorized" }, 401);
    const u = new URL(url);
    if (u.pathname === "/connections") return json(o.tenants.map((t) => ({ tenantId: t.id, tenantName: `Org ${t.id}` })));
    const tenant = o.tenants.find((t) => t.id === init.headers["xero-tenant-id"]);
    if (!tenant) return json({ Message: "AuthorizationUnsuccessful" }, 403);
    const p = u.pathname.replace("/api.xro/2.0", "");
    if (p === "/Organisation") return json({ Organisations: [{ BaseCurrency: tenant.currency }] });
    if (p === "/Accounts") return json({ Accounts: [] });
    if (p === "/ManualJournals" && init.method === "GET") {
      const want = /Narration=="(.*)"/.exec(u.searchParams.get("where") ?? "")?.[1];
      return json({ ManualJournals: b.entries.filter((e) => e.company === tenant.id && e.Narration === want).map((e) => ({ ManualJournalID: e.ManualJournalID, Status: e.Status })) });
    }
    if (p === "/ManualJournals" && init.method === "PUT") {
      const mj = (JSON.parse(String(init.body)) as { ManualJournals: Array<Record<string, unknown>> }).ManualJournals[0]!;
      const ManualJournalID = `mj-${tenant.id}-${b.entries.length + 1}`;
      b.write({ ...mj, ManualJournalID, company: tenant.id });
      return json({ ManualJournals: [{ ManualJournalID }] });
    }
    const one = /^\/ManualJournals\/([^/]+)$/.exec(p)?.[1];
    const hit = b.entries.find((e) => e.ManualJournalID === one && e.company === tenant.id);
    if (one && init.method === "GET") return hit ? json({ ManualJournals: [{ Status: hit.Status }] }) : json({ Message: "Not found" }, 404);
    if (one && init.method === "POST" && hit) return (hit.Status = "VOIDED"), json({ ManualJournals: [{ ManualJournalID: one }] });
    return json({ Message: `not served: ${p}` }, 404);
  };
  return { fetcher, entries: b.entries, dropNextWriteAnswer: b.dropNextWriteAnswer };
}

/** QuickBooks Online: one company (realm) per grant; journal entries found again by DocNumber. */
export function quickbooksApi(o: { token: string; realms: string[] }): RestFake {
  const b = base(o.token);
  const fetcher: Fetcher = async (url, init) => {
    if (!b.auth(init.headers)) return json({ Fault: { Error: [{ Detail: "AuthenticationFailed" }] } }, 401);
    const u = new URL(url);
    const realm = u.pathname.split("/")[3] ?? "";
    if (!o.realms.includes(realm)) return json({ Fault: { Error: [{ Detail: "realm not in this grant" }] } }, 403);
    const p = u.pathname.split(`/company/${realm}`)[1] ?? "";
    if (p.startsWith("/companyinfo/")) return json({ CompanyInfo: { CompanyName: `Company ${realm}` } });
    if (p === "/query") {
      const q = u.searchParams.get("query") ?? "";
      const doc = /DocNumber = '(.*)'/.exec(q)?.[1];
      const id = /Id = '(.*)'/.exec(q)?.[1];
      const mine = b.entries.filter((e) => e.company === realm && !e.deleted && (doc === undefined || e.DocNumber === doc) && (id === undefined || e.Id === id));
      return json({ QueryResponse: q.includes("from Account") ? { Account: [] } : { JournalEntry: mine.map((e) => ({ Id: e.Id, PrivateNote: e.PrivateNote })) } });
    }
    if (p === "/journalentry" && init.method === "POST" && !u.searchParams.has("operation")) {
      const Id = String(140 + b.entries.length + 1);
      b.write({ ...JSON.parse(String(init.body)), Id, company: realm });
      return json({ JournalEntry: { Id, SyncToken: "0" } });
    }
    return json({ Fault: { Error: [{ Detail: `not served: ${p}` }] } }, 404);
  };
  return { fetcher, entries: b.entries, dropNextWriteAnswer: b.dropNextWriteAnswer };
}
