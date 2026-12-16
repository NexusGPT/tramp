/**
 * The faults of the independent read (plan-v2/review-svc-bills-intake-tests.md), each red first: (a) a correction
 * restarts approvals on supplier, payment date and the saved restart list; (b) every path that writes an IBAN runs the
 * bank-account scan; (d) auto-submit is applied; and the foreign-bill rule of docs/CORE-SEAMS-V2.md (euro value at the
 * ECB rate of the bill's date, the own amount beside it, no rate: left out of euro sums).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { dbDescribe, g, startBench } from "./bench.js";
import type { Bench } from "./bench.js";
import { facturXPdf, DT_121 } from "./einvoice-files.js";
import { useRate } from "./fx-kit.js";
import { AURORE, deliver, mail, pdf, setUp } from "./mail-kit.js";

const DT = "bill_dt2026118";
const KNOWN = "BE68 5390 0754 7034"; // made a known account of Papeterie Ouest below (supplier_bank_account only)
const papeterie = (number: string) => facturXPdf({ ...DT_121, number, issued: "20261116", due: "20261214", seller: "Papeterie Ouest", iban: KNOWN, lines: [{ name: "Paper", net: "100.00" }], vat: "21.00", total: "121.00" });
const csv = (rows: string[]) => ({ entityId: AURORE, kind: "bills", file: { fileName: "bills.csv", contentType: "text/csv", contentBase64: Buffer.from(["supplier,number,total,issuedOn,dueOn,iban", ...rows].join("\n")).toString("base64") } });

dbDescribe("review faults: restarts, scans, auto-submit, foreign bills", () => {
  let bench: Bench;
  const live = async () => Number((await bench.rows(`SELECT count(*)::int AS n FROM approval WHERE bill_id = $1 AND reset = false`, [DT]))[0]?.n);
  const approve = async () => expect((await bench.call("camille", "POST", `/v1/bills/${DT}/approve`, { warningsShown: ["new_bank_account"] })).status).toBe(200);
  const alerts = async (id: string) => (await bench.rows(`SELECT kind, severity FROM bill_alert WHERE bill_id = $1 AND kind = 'new_bank_account'`, [id])).length;
  beforeAll(async () => {
    bench = await startBench("bills_review_writes", { withStores: true, reads: {} });
    await setUp(bench);
    await bench.rows(`INSERT INTO supplier_bank_account (id, organisation_id, supplier_id, iban, state, source) VALUES ('sba_revknown01', 'org_demogroup', 'sup_papouest1', $1, 'known', 'person')`, [KNOWN]);
  }, 300_000);
  afterAll(async () => bench?.close());

  it("REV-A1 a correction of the supplier, the payment date or a field on the saved restart list restarts approvals (PATCH /v1/bills/{id})", async () => {
    await approve();
    expect((await bench.call("marc", "PATCH", `/v1/bills/${DT}`, { supplierId: "sup_elecbenel" })).status).toBe(200);
    expect(await live(), "supplier").toBe(0);
    await approve();
    expect((await bench.call("marc", "PATCH", `/v1/bills/${DT}`, { paymentDate: "2026-12-10" })).status).toBe(200);
    expect(await live(), "payment date").toBe(0);
    await approve();
    expect((await bench.call("marc", "PATCH", `/v1/bills/${DT}`, { number: "DT-2026-118-A" })).status).toBe(200);
    expect(await live(), "control: the number is not on the list yet").toBe(1);
    expect((await bench.call("marc", "PUT", "/v1/bill-rules", { restartList: ["supplier", "total", "iban", "paymentDate", "number"] })).status).toBe(200);
    expect((await bench.call("marc", "PATCH", `/v1/bills/${DT}`, { number: "DT-2026-118-B" })).status).toBe(200);
    expect(await live(), "number, now on the list").toBe(0);
  });

  it("REV-A2 a restart list that drops only the IBAN is refused, and what is stored keeps the four", async () => {
    const res = await bench.call("marc", "PUT", "/v1/bill-rules", { restartList: ["supplier", "total", "paymentDate", "number"] });
    expect([res.status, g(res.body, "error.code")]).toEqual([400, "invalid"]);
    expect((await bench.rows(`SELECT restart_list FROM bill_setting WHERE organisation_id = 'org_demogroup'`))[0]?.restart_list).toEqual(["number"]);
  });

  it("REV-D1 auto-submit 'after 2' keeps a supplier with one clean bill at to_check; 'after 1' submits; an account known only in supplier_bank_account raises no alert", async () => {
    expect((await bench.call("marc", "PUT", "/v1/bill-rules", { autoSubmit: "after_2" })).status).toBe(200);
    const from = { from: "Papeterie <facturation@papeterie-ouest.example>" };
    const first = await deliver(bench, mail([pdf("PO-2026-201.pdf", papeterie("PO-2026-201"))], from));
    expect((await bench.rows(`SELECT stage FROM bill WHERE id = $1`, [first.billIds[0]]))[0]?.stage).toBe("to_check");
    expect(await alerts(first.billIds[0]!), "known in supplier_bank_account only: no alert").toBe(0);
    expect((await bench.call("marc", "PUT", "/v1/bill-rules", { autoSubmit: "after_1" })).status).toBe(200);
    const second = await deliver(bench, mail([pdf("PO-2026-202.pdf", papeterie("PO-2026-202"))], from));
    expect((await bench.rows(`SELECT stage, auto_submitted FROM bill WHERE id = $1`, [second.billIds[0]]))[0]).toEqual({ stage: "to_approve", auto_submitted: true });
  });

  it("REV-D2 'submit complete imported drafts' sends a complete imported row to approval", async () => {
    expect((await bench.call("marc", "PUT", "/v1/bill-intake", { autoSubmitImports: true })).status).toBe(200);
    const res = await bench.call("marc", "POST", "/v1/bills/imports", csv([`Papeterie Ouest,PO-IMP-10,80.00,2026-11-16,2026-12-16,${KNOWN}`]));
    expect((await bench.rows(`SELECT stage FROM bill WHERE id = $1`, [g(res.body, "id")]))[0]?.stage, res.text.slice(0, 200)).toBe("to_approve");
  });

  it("REV-B1 a correction, an import and a copy that write a new bank account each raise the red alert", async () => {
    expect((await bench.call("marc", "PATCH", "/v1/bills/bill_eb5521000", { iban: KNOWN })).status).toBe(200);
    expect(await alerts("bill_eb5521000"), "correction").toBe(1);
    const imported = await bench.call("marc", "POST", "/v1/bills/imports", csv(["Papeterie Ouest,PO-IMP-9,50.00,2026-11-16,2026-12-16,BE71 0961 2345 6769"]));
    expect(imported.status, imported.text.slice(0, 200)).toBe(201);
    expect(await alerts(String(g(imported.body, "id"))), "import").toBe(1);
    const copy = await bench.call("marc", "POST", `/v1/bills/${DT}/copy`);
    expect(copy.status, copy.text.slice(0, 200)).toBe(200);
    expect(await alerts(String(g(copy.body, "id"))), "copy of a bill to the pending account").toBe(1);
  });

  it("REV-F1 a USD bill of $1,200.00 dated 10 Nov at rate 1.08 shows €1,111.11 with its USD original; a sum over EUR and USD; a USD bill with no rate", async () => {
    await useRate(bench, "USD", "2026-11-10", 1_080_000);
    const add = (id: string, cents: number, currency: string, issued: string) => bench.rows(
      `INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, total_currency, issued_on, due_on, iban, file_key, source, stage, created_at)
       VALUES ($1, 'ent_cobalt01', 'sup_test12', $1, $2, $3, $4::date, '2026-12-20', 'BE00 0000 0001 0012', 'ent_cobalt01/x/scan.pdf', 'upload', 'to_approve', now())`, [id, cents, currency, issued]);
    await add("bill_revusd0001", 120000, "USD", "2026-11-10");
    await add("bill_reveur0001", 50000, "EUR", "2026-11-10");
    await add("bill_revusd0002", 120000, "USD", "2026-10-01");
    const usd = await bench.call("marc", "GET", "/v1/bills/bill_revusd0001");
    expect([g(usd.body, "amount"), g(usd.body, "original")], usd.text.slice(0, 300)).toEqual([{ cents: 111111, currency: "EUR" }, { amount: { cents: 120000, currency: "USD" }, rateDate: "2026-11-10" }]);
    const list = await bench.call("marc", "GET", "/v1/bills?entityId=ent_cobalt01&month=2026-12");
    expect(g(list.body, "byStage.to_approve"), list.text.slice(0, 300)).toEqual({ cents: 161111, currency: "EUR" });
    const none = ((g(list.body, "items") ?? []) as Array<{ billId: string; amount: unknown; original?: unknown }>).find((i) => i.billId === "bill_revusd0002");
    expect([none?.amount, none?.original]).toEqual([null, { amount: { cents: 120000, currency: "USD" }, rateDate: null }]);
  });
});
