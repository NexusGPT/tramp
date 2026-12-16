import { describe, expect, it } from "vitest";
import { odooConnector } from "../../../src/adapters/accounting/odoo.js";
import { garageEntry, linkOf, recordedFetch, rpcResult } from "./recorded.js";
import type { Recorded } from "./recorded.js";

// docs/spec/accounting-sync.md section 3, SYNC-20 (P1). Check that can fail: "Running the connector's test set against a
// local Odoo creates each entry kind once, with the right company". No local Odoo and no test account exist yet: this
// set runs the connector against RECORDED replies of Odoo's JSON-RPC API; SYNC-20 stays UNPROVEN until it runs on a real one.
const ODOO = "http://127.0.0.1:8069";
const LINK = linkOf("odoo", "2", ODOO, { database: "groupe", user: "sync@example.test", key: "recorded-test-key" });

const replies = (moveFound: boolean): Recorded[] => [
  { method: "POST", url: ["/jsonrpc"], body: ['"common"', '"authenticate"'], reply: rpcResult(7) },
  { method: "POST", url: ["/jsonrpc"], body: ['"res.company"', '"read"'], reply: rpcResult([{ id: 2, currency_id: [1, "EUR"] }]) },
  { method: "POST", url: ["/jsonrpc"], body: ['"res.company"', '"search_read"'], reply: rpcResult([{ id: 1, name: "Groupe Centres" }, { id: 2, name: "Centre Aurore SRL" }, { id: 3, name: "Centre Lumen SRL" }]) },
  { method: "POST", url: ["/jsonrpc"], body: ['"account.account"'], reply: rpcResult([{ id: 610, code: "612000", name: "Vehicle maintenance" }, { id: 550, code: "550000", name: "Bank" }]) },
  { method: "POST", url: ["/jsonrpc"], body: ['"account.tax"'], reply: rpcResult([{ id: 21, name: "21% purchase", description: "V21" }]) },
  { method: "POST", url: ["/jsonrpc"], body: ['"account.analytic.account"'], reply: rpcResult([]) },
  { method: "POST", url: ["/jsonrpc"], body: ['"account.journal"'], reply: rpcResult([{ id: 7, name: "Bank", type: "bank" }]) },
  { method: "POST", url: ["/jsonrpc"], body: ['"account.move"', '"search_read"', '"ref"'], reply: rpcResult(moveFound ? [{ id: 8812 }] : []) },
  { method: "POST", url: ["/jsonrpc"], body: ['"account.move"', '"create"'], reply: rpcResult([8812]) },
  { method: "POST", url: ["/jsonrpc"], body: ['"account.move"', '"action_post"'], reply: rpcResult(true) },
  { method: "POST", url: ["/jsonrpc"], body: ['"ir.attachment"', '"create"'], reply: rpcResult([501]) },
];

const callsOf = (sent: Array<{ body: string }>, model: string, method: string) =>
  sent.map((s) => JSON.parse(s.body) as { params: { args: unknown[] } }).filter((b) => b.params.args[3] === model && b.params.args[4] === method).map((b) => b.params.args);

describe("SYNC-20 the Odoo connector (recorded replies; UNPROVEN against a live Odoo)", () => {
  it("SYNC-20 lists the companies, reads the chart of company 2 only, and creates the movement's entry once, in company 2, with its file", async () => {
    const rec = recordedFetch(replies(false));
    const odoo = odooConnector(rec.fetcher);
    expect((await odoo.listCompanies({ ...LINK, remoteCompanyId: null })).map((c) => c.remoteId), "3 companies").toEqual(["1", "2", "3"]);
    const chart = await odoo.readChart(LINK);
    expect(chart.lists[0]!.options.map((o) => [o.remoteId, o.code]), "the accounts with their Odoo ids").toEqual([["610", "612000"], ["550", "550000"]]);
    expect(JSON.stringify(callsOf(rec.sent, "account.account", "search_read")[0]), "the chart is read for company 2 only").toContain('["company_ids","in",[2]]');

    expect(await odoo.findEntry(LINK, "tramp mv_gn20261017"), "not in Odoo yet").toBeNull();
    const pushed = await odoo.pushEntry(LINK, garageEntry("610", "550", "7"));
    expect(pushed.remoteId, "Odoo's move id").toBe("8812");
    const [create] = callsOf(rec.sent, "account.move", "create");
    const move = (create![5] as unknown[][])[0]![0] as { company_id: number; ref: string; journal_id: number; line_ids: Array<[number, number, { account_id: number; debit: number; credit: number }]> };
    expect(move.company_id, "the entry is created in company 2").toBe(2);
    expect(move.ref, "with the tramp reference").toBe("tramp mv_gn20261017");
    expect(move.journal_id, "in the bank journal").toBe(7);
    expect(move.line_ids.map(([, , l]) => [l.account_id, l.debit, l.credit]), "6120 debit 1731.40, bank credit 1731.40").toEqual([[610, 1731.4, 0], [550, 0, 1731.4]]);
    expect(callsOf(rec.sent, "account.move", "create").length, "created once").toBe(1);
    expect(callsOf(rec.sent, "account.move", "action_post")[0]![5], "and posted").toEqual([[8812]]);

    await odoo.attachFile(LINK, pushed.remoteId, { fileName: "garage-receipt.pdf", contentType: "application/pdf", bytes: new Uint8Array([37, 80, 68, 70]) });
    const [attach] = callsOf(rec.sent, "ir.attachment", "create");
    expect((attach![5] as Array<Array<Record<string, unknown>>>)[0]![0], "the PDF goes on the move").toMatchObject({ res_model: "account.move", res_id: 8812, mimetype: "application/pdf", datas: "JVBERg==" });
    expect(rec.unmatched, "every request had its recorded reply").toEqual([]);
    expect(rec.sent.map((s) => `${s.url} ${JSON.stringify(s.headers)}`).join(" "), "the key is never in an address or a header").not.toContain("recorded-test-key");
  });

  it("SYNC-20 an entry already in Odoo is found by its reference in the same company, so nothing is created twice", async () => {
    const rec = recordedFetch(replies(true));
    const found = await odooConnector(rec.fetcher).findEntry(LINK, "tramp mv_gn20261017");
    expect(found?.remoteId, "found by ref").toBe("8812");
    const [search] = callsOf(rec.sent, "account.move", "search_read");
    expect(JSON.stringify(search![5]), "searched in company 2 only").toContain('["company_id","=",2]');
    expect(callsOf(rec.sent, "account.move", "create"), "no create").toEqual([]);
  });

  it("SYNC-20 an entry with no bank or card account is refused before Odoo is called", async () => {
    const rec = recordedFetch(replies(false));
    await expect(odooConnector(rec.fetcher).pushEntry(LINK, garageEntry("610", null as never, "7"))).rejects.toThrow(/Set the bank or card account/);
    expect(rec.sent, "nothing sent").toEqual([]);
  });
});
