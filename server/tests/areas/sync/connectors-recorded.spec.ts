import { describe, expect, it } from "vitest";
import { exactConnector } from "../../../src/adapters/accounting/exact.js";
import { quickbooksConnector } from "../../../src/adapters/accounting/quickbooks.js";
import { xeroConnector } from "../../../src/adapters/accounting/xero.js";
import { garageEntry, linkOf, recordedFetch } from "./recorded.js";

// Exact Online, Xero and QuickBooks Online (accounting-sync.md SYNC-01, section 7 "Entry kinds per connector"): each
// connector against RECORDED replies of its documented API. All three stay UNPROVEN until a test account exists.
const TOKEN = { accessToken: "recorded-access-token" };

describe("Exact Online connector (recorded replies; UNPROVEN)", () => {
  it("lists divisions, then books the Garage payment once in the PICKED division 5678 (not the current 1234), balanced", async () => {
    const rec = recordedFetch([
      { method: "GET", url: ["/api/v1/current/Me"], reply: { d: { results: [{ CurrentDivision: 1234 }] } } },
      { method: "GET", url: ["/api/v1/1234/system/AllDivisions"], reply: { d: { results: [{ Code: 1234, Description: "Centre Aurore" }, { Code: 5678, Description: "Centre Lumen" }] } } },
      { method: "GET", url: ["/api/v1/5678/financialtransaction/TransactionLines", "tramp%20mv_gn20261017"], reply: { d: { results: [] } } },
      { method: "POST", url: ["/api/v1/5678/generaljournalentry/GeneralJournalEntries"], status: 201, reply: { d: { EntryID: "5f0c7a52-0000-4000-8000-000000001731" } } },
    ]);
    const exact = exactConnector(rec.fetcher);
    const link = linkOf("exact_online", "5678", null, TOKEN);
    expect((await exact.listCompanies(link)).map((c) => c.remoteId), "two divisions").toEqual(["1234", "5678"]);
    expect(await exact.findEntry(link, "tramp mv_gn20261017"), "not booked yet").toBeNull();
    const pushed = await exact.pushEntry(link, garageEntry("gl-6120", "gl-550", "90"));
    expect(pushed.remoteId).toBe("5f0c7a52-0000-4000-8000-000000001731");
    const post = rec.sent.find((s) => s.method === "POST")!;
    expect(post.url, "the picked division, never the current one").toContain("/api/v1/5678/");
    const body = JSON.parse(post.body) as { JournalCode: string; GeneralJournalEntryLines: Array<{ GLAccount: string; AmountFC: number; Description: string }> };
    expect(body.JournalCode, "in the chosen general journal").toBe("90");
    expect(body.GeneralJournalEntryLines.map((l) => [l.GLAccount, l.AmountFC]), "debit 1731.40, credit 1731.40").toEqual([["gl-6120", 1731.4], ["gl-550", -1731.4]]);
    expect(body.GeneralJournalEntryLines.every((l) => l.Description === "tramp mv_gn20261017"), "each line carries the reference").toBe(true);
    expect(post.headers.authorization, "the token goes in the header").toBe("Bearer recorded-access-token");
    expect(rec.unmatched).toEqual([]);
    await expect(exact.attachFile(link, pushed.remoteId, { fileName: "a.pdf", contentType: "application/pdf", bytes: new Uint8Array(1) }), "attachments answer not_supported").rejects.toThrow(/does not support attachFile/);
  });
});

describe("Xero connector (recorded replies; UNPROVEN)", () => {
  it("books the Garage payment once as a posted manual journal of the entity's organisation, by account codes", async () => {
    const rec = recordedFetch([
      { method: "GET", url: ["/connections"], reply: [{ tenantId: "tenant-lumen", tenantName: "Centre Lumen" }, { tenantId: "tenant-aurore", tenantName: "Centre Aurore" }] },
      { method: "GET", url: ["/api.xro/2.0/Organisation"], reply: { Organisations: [{ BaseCurrency: "EUR" }] } },
      { method: "GET", url: ["/api.xro/2.0/ManualJournals?where="], reply: { ManualJournals: [] } },
      { method: "PUT", url: ["/api.xro/2.0/ManualJournals"], reply: { ManualJournals: [{ ManualJournalID: "mj-1731" }] } },
      { method: "PUT", url: ["/api.xro/2.0/ManualJournals/mj-1731/Attachments/garage-receipt.pdf"], reply: { Attachments: [{ AttachmentID: "att-1" }] } },
    ]);
    const xero = xeroConnector(rec.fetcher);
    const link = linkOf("xero", "tenant-aurore", null, TOKEN);
    expect((await xero.listCompanies(link)).map((c) => c.remoteId), "two organisations; Aurore's is the second").toEqual(["tenant-lumen", "tenant-aurore"]);
    expect(await xero.findEntry(link, "tramp mv_gn20261017")).toBeNull();
    const pushed = await xero.pushEntry(link, garageEntry("612", "090", null));
    await xero.attachFile(link, pushed.remoteId, { fileName: "garage-receipt.pdf", contentType: "application/pdf", bytes: new Uint8Array([1, 2]) });
    const put = rec.sent.find((s) => s.method === "PUT" && s.url.endsWith("/ManualJournals"))!;
    const journal = (JSON.parse(put.body) as { ManualJournals: Array<{ Narration: string; Status: string; JournalLines: Array<{ LineAmount: number; AccountCode: string }> }> }).ManualJournals[0]!;
    expect(put.headers["xero-tenant-id"], "the entity's own organisation").toBe("tenant-aurore");
    expect(journal.Narration).toBe("tramp mv_gn20261017");
    expect(journal.Status).toBe("POSTED");
    expect(journal.JournalLines.map((l) => [l.AccountCode, l.LineAmount]), "debit positive, credit negative, sum 0").toEqual([["612", 1731.4], ["090", -1731.4]]);
    expect(rec.sent.filter((s) => s.method === "PUT" && s.url.endsWith("/ManualJournals")).length, "created once").toBe(1);
    expect(rec.unmatched).toEqual([]);
  });
});

describe("QuickBooks Online connector (recorded replies; UNPROVEN)", () => {
  it("books the Garage payment once as a JournalEntry of the entity's company (realm), found again by DocNumber and note", async () => {
    const rec = recordedFetch([
      { method: "GET", url: ["/v3/company/9130/query", "DocNumber"], reply: { QueryResponse: { JournalEntry: [{ Id: "145", PrivateNote: "tramp mv_gn20261017" }] } } },
      { method: "POST", url: ["/v3/company/9130/journalentry"], reply: { JournalEntry: { Id: "145", SyncToken: "0" } } },
    ]);
    const qbo = quickbooksConnector(rec.fetcher);
    const link = linkOf("quickbooks_online", "9130", null, TOKEN);
    const pushed = await qbo.pushEntry(link, garageEntry("61", "35", null));
    expect(pushed.remoteId).toBe("145");
    const body = JSON.parse(rec.sent[0]!.body) as { DocNumber: string; PrivateNote: string; Line: Array<{ Amount: number; JournalEntryLineDetail: { PostingType: string; AccountRef: { value: string } } }> };
    expect(body.DocNumber.length, "DocNumber fits QuickBooks' 21 characters").toBeLessThanOrEqual(21);
    expect(body.PrivateNote).toBe("tramp mv_gn20261017");
    expect(body.Line.map((l) => [l.JournalEntryLineDetail.AccountRef.value, l.JournalEntryLineDetail.PostingType, l.Amount])).toEqual([["61", "Debit", 1731.4], ["35", "Credit", 1731.4]]);
    expect((await qbo.findEntry(link, "tramp mv_gn20261017"))?.remoteId, "found again before any re-push").toBe("145");
    expect(rec.unmatched).toEqual([]);
  });
});
