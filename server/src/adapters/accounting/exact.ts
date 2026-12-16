import { amountNumber, companyOf, credentialOf, jsonOf, timedFetch } from "./http.js";
import type { Fetcher } from "./http.js";
import { NotSupported, SoftwareError } from "./port.js";
import type { Connector, EntryState, SoftwareLink } from "./port.js";

/** The Belgian Exact Online host (each country has its own; the connection's base_url overrides it). */
export const EXACT_BE = "https://start.exactonline.be";

type OData<T> = { d: { results: T[] } | T };
const resultsOf = <T>(body: unknown): T[] => {
  const d = (body as OData<T>).d;
  return Array.isArray((d as { results?: T[] }).results) ? (d as { results: T[] }).results : [d as T];
};

/**
 * The Exact Online connector, over the REST API v1 (Bearer token; the entity's division in every path). A movement
 * becomes a general journal entry whose lines' Description is "tramp <subject id>"; AmountFC is positive for a debit,
 * negative for a credit; accounts are GL account ids. Attachments need the Documents API: not supported here yet.
 * UNPROVEN: recorded replies only.
 */
export function exactConnector(fetcher?: Fetcher): Connector {
  const send = timedFetch(fetcher);
  const host = (link: SoftwareLink) => (link.baseUrl ?? EXACT_BE).replace(/\/+$/, "");
  const headers = (link: SoftwareLink) => ({ authorization: `Bearer ${credentialOf(link).accessToken ?? ""}`, accept: "application/json", "content-type": "application/json" });
  const call = async (link: SoftwareLink, method: string, path: string, body?: unknown) =>
    jsonOf(await send(`${host(link)}/api/v1${path}`, { method, headers: headers(link), ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), `Exact ${method} ${path.split("?")[0]}`);
  const div = (link: SoftwareLink) => encodeURIComponent(companyOf(link));
  const entryLink = (link: SoftwareLink, id: string) => `${host(link)}/docs/FinTransactionEntry.aspx?EntryID=${id}&_Division_=${companyOf(link)}`;

  return {
    async listCompanies(link) {
      const [me] = resultsOf<{ CurrentDivision: number }>(await call(link, "GET", "/current/Me?$select=CurrentDivision"));
      if (!me) throw new SoftwareError("Exact answered with no current division");
      return resultsOf<{ Code: number; Description: string }>(await call(link, "GET", `/${me.CurrentDivision}/system/AllDivisions?$select=Code,Description`)).map((d) => ({ remoteId: String(d.Code), name: d.Description }));
    },
    async readChart(link) {
      const accounts = resultsOf<{ ID: string; Code: string; Description: string }>(await call(link, "GET", `/${div(link)}/financial/GLAccounts?$select=ID,Code,Description`));
      const journals = resultsOf<{ Code: string; Description: string; Type: number }>(await call(link, "GET", `/${div(link)}/financial/Journals?$select=Code,Description,Type`));
      return {
        lists: [{ kind: "ledger_account", remoteId: "glaccounts", name: "Ledger account", options: accounts.map((a) => ({ remoteId: a.ID, code: a.Code.trim(), name: a.Description })) }],
        journals: journals.map((j) => ({ remoteId: j.Code, name: j.Description, type: String(j.Type) })),
      };
    },
    async readSuppliers() {
      throw new NotSupported("exact_online", "readSuppliers");
    },
    async readLockDate() {
      throw new NotSupported("exact_online", "readLockDate");
    },
    async findEntry(link, reference) {
      const filter = encodeURIComponent(`Description eq '${reference.replace(/'/g, "''")}'`);
      const [line] = resultsOf<{ EntryID: string }>(await call(link, "GET", `/${div(link)}/financialtransaction/TransactionLines?$filter=${filter}&$select=EntryID&$top=1`));
      return line?.EntryID ? { remoteId: line.EntryID, remoteLink: entryLink(link, line.EntryID) } : null;
    },
    async pushEntry(link, e) {
      if (e.counterAccountRef === null) throw new SoftwareError("Set the bank or card account of this kind in Sync settings");
      if (e.journalRef === null) throw new SoftwareError("Set the general journal of this kind in Sync settings");
      const sign = e.direction === "out" ? 1 : -1;
      const lines = e.lines.map((l) => ({ GLAccount: l.accountRef, AmountFC: sign * amountNumber(l.amount), Description: e.reference, Date: e.date }));
      lines.push({ GLAccount: e.counterAccountRef, AmountFC: -sign * amountNumber(e.amount), Description: e.reference, Date: e.date });
      const body = await call(link, "POST", `/${div(link)}/generaljournalentry/GeneralJournalEntries`, { JournalCode: e.journalRef, Currency: e.currency, GeneralJournalEntryLines: lines });
      const [entry] = resultsOf<{ EntryID: string }>(body);
      if (!entry?.EntryID) throw new SoftwareError("Exact answered with no entry id");
      return { remoteId: entry.EntryID, remoteLink: entryLink(link, entry.EntryID) };
    },
    async attachFile() {
      throw new NotSupported("exact_online", "attachFile");
    },
    async readEntryState(link, remoteIds) {
      const out: Record<string, EntryState> = {};
      for (const id of remoteIds) {
        const res = await send(`${host(link)}/api/v1/${div(link)}/generaljournalentry/GeneralJournalEntries(guid'${id.replace(/'/g, "")}')`, { method: "GET", headers: headers(link) });
        out[id] = res.status === 404 ? "deleted" : (await jsonOf(res, "Exact entry"), "present");
      }
      return out;
    },
    async deleteEntry(link, input) {
      await call(link, "DELETE", `/${div(link)}/generaljournalentry/GeneralJournalEntries(guid'${input.remoteId.replace(/'/g, "")}')`);
    },
  };
}
