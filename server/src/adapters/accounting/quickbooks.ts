import { amountNumber, companyOf, credentialOf, jsonOf, timedFetch } from "./http.js";
import type { Fetcher } from "./http.js";
import { NotSupported, SoftwareError } from "./port.js";
import type { Connector, EntryState, SoftwareLink } from "./port.js";

export const QBO_API = "https://quickbooks.api.intuit.com";
const MINOR_VERSION = "75";

/** QuickBooks DocNumber holds 21 characters: the tail of the subject id (its random part keeps it unique). */
export function docNumberOf(reference: string): string {
  return reference.replace(/^tramp\s+/, "").slice(-21);
}

/**
 * The QuickBooks Online connector, over the Accounting API v3 (Bearer token; one company per grant: the realm id is
 * the connection's remote company). A movement becomes a JournalEntry (DocNumber = the subject id's tail, PrivateNote =
 * "tramp <subject id>"). UNPROVEN: recorded replies only.
 */
export function quickbooksConnector(fetcher?: Fetcher): Connector {
  const send = timedFetch(fetcher);
  const base = (link: SoftwareLink) => `${QBO_API}/v3/company/${encodeURIComponent(companyOf(link))}`;
  const auth = (link: SoftwareLink) => ({ authorization: `Bearer ${credentialOf(link).accessToken ?? ""}`, accept: "application/json" });
  const get = async (link: SoftwareLink, path: string) => jsonOf(await send(`${base(link)}${path}${path.includes("?") ? "&" : "?"}minorversion=${MINOR_VERSION}`, { method: "GET", headers: auth(link) }), `QuickBooks ${path.split("?")[0]}`);
  const post = async (link: SoftwareLink, path: string, body: unknown) =>
    jsonOf(await send(`${base(link)}${path}${path.includes("?") ? "&" : "?"}minorversion=${MINOR_VERSION}`, { method: "POST", headers: { ...auth(link), "content-type": "application/json" }, body: JSON.stringify(body) }), `QuickBooks ${path.split("?")[0]}`);
  const query = async (link: SoftwareLink, q: string) => ((await get(link, `/query?query=${encodeURIComponent(q)}`)) as { QueryResponse: Record<string, unknown> }).QueryResponse;
  const entryLink = (id: string) => `https://app.qbo.intuit.com/app/journal?txnId=${id}`;

  return {
    async listCompanies(link) {
      if (link.remoteCompanyId === null) return [];
      const body = (await get(link, `/companyinfo/${encodeURIComponent(link.remoteCompanyId)}`)) as { CompanyInfo: { CompanyName: string } };
      return [{ remoteId: link.remoteCompanyId, name: body.CompanyInfo.CompanyName }];
    },
    async readChart(link) {
      const accounts = ((await query(link, "select Id, AcctNum, Name from Account where Active = true")).Account ?? []) as Array<{ Id: string; AcctNum?: string; Name: string }>;
      return { lists: [{ kind: "ledger_account", remoteId: "accounts", name: "Ledger account", options: accounts.map((a) => ({ remoteId: a.Id, code: a.AcctNum ?? a.Id, name: a.Name })) }], journals: [] };
    },
    async readSuppliers() {
      throw new NotSupported("quickbooks_online", "readSuppliers");
    },
    async readLockDate() {
      throw new NotSupported("quickbooks_online", "readLockDate");
    },
    async findEntry(link, reference) {
      const found = ((await query(link, `select Id, PrivateNote from JournalEntry where DocNumber = '${docNumberOf(reference)}'`)).JournalEntry ?? []) as Array<{ Id: string; PrivateNote?: string }>;
      const mine = found.find((j) => j.PrivateNote === reference);
      return mine ? { remoteId: mine.Id, remoteLink: entryLink(mine.Id) } : null;
    },
    async pushEntry(link, e) {
      if (e.counterAccountRef === null) throw new SoftwareError("Set the bank or card account of this kind in Sync settings");
      const debitLines = e.direction === "out";
      const line = (account: string, amount: string, description: string, debit: boolean) => ({
        Amount: amountNumber(amount),
        Description: description,
        DetailType: "JournalEntryLineDetail",
        JournalEntryLineDetail: { PostingType: debit ? "Debit" : "Credit", AccountRef: { value: account } },
      });
      const Line = [...e.lines.map((l) => line(l.accountRef!, l.amount, l.memo ?? e.reference, debitLines)), line(e.counterAccountRef, e.amount, e.partnerName ?? e.reference, !debitLines)];
      const body = (await post(link, "/journalentry", { DocNumber: docNumberOf(e.reference), TxnDate: e.date, PrivateNote: e.reference, CurrencyRef: { value: e.currency }, Line })) as { JournalEntry: { Id: string } };
      return { remoteId: body.JournalEntry.Id, remoteLink: entryLink(body.JournalEntry.Id) };
    },
    async attachFile(link, remoteId, file) {
      const form = new FormData();
      const meta = { AttachableRef: [{ EntityRef: { type: "JournalEntry", value: remoteId } }], FileName: file.fileName, ContentType: file.contentType };
      form.append("file_metadata_01", new Blob([JSON.stringify(meta)], { type: "application/json" }), "attachment.json");
      form.append("file_content_01", new Blob([Buffer.from(file.bytes)], { type: file.contentType }), file.fileName);
      await jsonOf(await send(`${base(link)}/upload?minorversion=${MINOR_VERSION}`, { method: "POST", headers: auth(link), body: form }), "QuickBooks upload");
    },
    async readEntryState(link, remoteIds) {
      const out: Record<string, EntryState> = {};
      for (const id of remoteIds) {
        const found = ((await query(link, `select Id from JournalEntry where Id = '${id.replace(/'/g, "")}'`)).JournalEntry ?? []) as unknown[];
        out[id] = found.length > 0 ? "present" : "deleted";
      }
      return out;
    },
    async deleteEntry(link, input) {
      const body = (await get(link, `/journalentry/${encodeURIComponent(input.remoteId)}`)) as { JournalEntry: { Id: string; SyncToken: string } };
      await post(link, "/journalentry?operation=delete", { Id: body.JournalEntry.Id, SyncToken: body.JournalEntry.SyncToken });
    },
  };
}
