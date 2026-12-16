import { amountNumber, companyOf, credentialOf, jsonOf, timedFetch } from "./http.js";
import type { Fetcher } from "./http.js";
import { NotSupported, SoftwareError } from "./port.js";
import type { Connector, EntryState, SoftwareLink } from "./port.js";

export const XERO_API = "https://api.xero.com";

/**
 * The Xero connector, over the Xero Accounting API 2.0 (Bearer token, header Xero-tenant-id = the entity's
 * organisation). A movement becomes a POSTED manual journal whose Narration is "tramp <subject id>"; a line's amount is
 * positive for a debit, negative for a credit; accounts are named by their Code. UNPROVEN: recorded replies only.
 */
export function xeroConnector(fetcher?: Fetcher): Connector {
  const send = timedFetch(fetcher);
  const headers = (link: SoftwareLink, json = true): Record<string, string> => ({
    authorization: `Bearer ${credentialOf(link).accessToken ?? ""}`,
    "xero-tenant-id": companyOf(link),
    accept: "application/json",
    ...(json ? { "content-type": "application/json" } : {}),
  });
  const call = async (link: SoftwareLink, method: string, path: string, body?: unknown) =>
    jsonOf(await send(`${XERO_API}/api.xro/2.0${path}`, { method, headers: headers(link), ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), `Xero ${method} ${path.split("?")[0]}`);
  const journalLink = (id: string) => `https://go.xero.com/Journal/View.aspx?invoiceID=${id}`;

  return {
    async listCompanies(link) {
      const c = credentialOf(link);
      const res = await send(`${XERO_API}/connections`, { method: "GET", headers: { authorization: `Bearer ${c.accessToken ?? ""}`, accept: "application/json" } });
      return ((await jsonOf(res, "Xero connections")) as Array<{ tenantId: string; tenantName: string }>).map((t) => ({ remoteId: t.tenantId, name: t.tenantName }));
    },
    async readChart(link) {
      const body = (await call(link, "GET", "/Accounts?where=Status%3D%3D%22ACTIVE%22")) as { Accounts: Array<{ Code?: string; Name: string; AccountID: string }> };
      const withCode = body.Accounts.filter((a) => typeof a.Code === "string" && a.Code.length > 0);
      return { lists: [{ kind: "ledger_account", remoteId: "accounts", name: "Ledger account", options: withCode.map((a) => ({ remoteId: a.Code!, code: a.Code!, name: a.Name })) }], journals: [] };
    },
    async readSuppliers() {
      throw new NotSupported("xero", "readSuppliers");
    },
    async readLockDate(link) {
      const body = (await call(link, "GET", "/Organisation")) as { Organisations: Array<{ PeriodLockDate?: string }> };
      const raw = body.Organisations[0]?.PeriodLockDate ?? null;
      const ms = raw?.match(/\/Date\((\d+)/)?.[1];
      return ms ? new Date(Number(ms)).toISOString().slice(0, 10) : null;
    },
    async findEntry(link, reference) {
      const where = encodeURIComponent(`Narration=="${reference.replace(/"/g, "")}"`);
      const body = (await call(link, "GET", `/ManualJournals?where=${where}`)) as { ManualJournals: Array<{ ManualJournalID: string; Status: string }> };
      const live = body.ManualJournals.find((m) => m.Status !== "VOIDED" && m.Status !== "DELETED");
      return live ? { remoteId: live.ManualJournalID, remoteLink: journalLink(live.ManualJournalID) } : null;
    },
    async pushEntry(link, e) {
      if (e.counterAccountRef === null) throw new SoftwareError("Set the bank or card account of this kind in Sync settings");
      // A manual journal is in the organisation's own currency only: a payment in another one fails, never converted here.
      const org = (await call(link, "GET", "/Organisation")) as { Organisations: Array<{ BaseCurrency?: string }> };
      const base = org.Organisations[0]?.BaseCurrency;
      if (base !== e.currency) throw new SoftwareError(`Xero manual journals are in ${base ?? "the organisation's currency"} only; this payment is in ${e.currency}`);
      const sign = e.direction === "out" ? 1 : -1;
      const JournalLines = e.lines.map((l) => ({ LineAmount: sign * amountNumber(l.amount), AccountCode: l.accountRef, Description: l.memo ?? e.reference }));
      JournalLines.push({ LineAmount: -sign * amountNumber(e.amount), AccountCode: e.counterAccountRef, Description: e.partnerName ?? e.reference });
      const body = (await call(link, "PUT", "/ManualJournals", { ManualJournals: [{ Narration: e.reference, Date: e.date, Status: "POSTED", LineAmountTypes: "NoTax", JournalLines }] })) as {
        ManualJournals: Array<{ ManualJournalID: string }>;
      };
      const id = body.ManualJournals[0]?.ManualJournalID;
      if (!id) throw new SoftwareError("Xero answered with no journal id");
      return { remoteId: id, remoteLink: journalLink(id) };
    },
    async attachFile(link, remoteId, file) {
      const res = await send(`${XERO_API}/api.xro/2.0/ManualJournals/${remoteId}/Attachments/${encodeURIComponent(file.fileName)}`, {
        method: "PUT",
        headers: { ...headers(link, false), "content-type": file.contentType },
        body: file.bytes,
      });
      await jsonOf(res, "Xero attachment");
    },
    async readEntryState(link, remoteIds) {
      const out: Record<string, EntryState> = {};
      for (const id of remoteIds) {
        const res = await send(`${XERO_API}/api.xro/2.0/ManualJournals/${id}`, { method: "GET", headers: headers(link) });
        if (res.status === 404) {
          out[id] = "deleted";
          continue;
        }
        const body = (await jsonOf(res, "Xero journal")) as { ManualJournals: Array<{ Status: string }> };
        out[id] = ["VOIDED", "DELETED"].includes(body.ManualJournals[0]?.Status ?? "DELETED") ? "deleted" : "present";
      }
      return out;
    },
    async deleteEntry(link, input) {
      await call(link, "POST", `/ManualJournals/${input.remoteId}`, { ManualJournals: [{ ManualJournalID: input.remoteId, Status: "VOIDED" }] });
    },
  };
}
