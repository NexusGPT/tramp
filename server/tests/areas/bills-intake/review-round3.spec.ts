/**
 * Round 3 of the independent read (plan-v2/review-svc-bills-intake-tests-2.md): one test per fault it named, each a check
 * that can fail (currency kept, euro sums and exports, restart fields, approved accounts, scopes, auto-submit conditions).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { registerRolePolicy } from "../../../src/core/access.js";
import { dbDescribe, g, startBench } from "./bench.js";
import type { Bench } from "./bench.js";
import { facturXPdf, DT_121 } from "./einvoice-files.js";
import { useRate } from "./fx-kit.js";
import { unzip } from "./zip-kit.js";
import { deliver, mail, pdf, setUp } from "./mail-kit.js";

const KNOWN = "BE68 5390 0754 7034";
const papeterie = (number: string, iban = KNOWN) => facturXPdf({ ...DT_121, number, issued: "20261116", due: "20261214", seller: "Papeterie Ouest", iban, lines: [{ name: "Paper", net: "100.00" }], vat: "21.00", total: "121.00" });
const fromPapeterie = { from: "Papeterie <facturation@papeterie-ouest.example>" };
dbDescribe("review round 3: currency kept, euro sums, restart fields, scopes, auto-submit conditions", () => {
  let bench: Bench;
  let redId = "";
  const one = async (text: string, v: unknown[] = []) => (await bench.rows(text, v))[0];
  const file = async (answer: unknown) => (await bench.app.inject({ method: "GET", url: String(g(answer, "download.url")).replace(/^https?:\/\/[^/]+/, "") })).rawPayload;
  beforeAll(async () => {
    bench = await startBench("bills_review_r3", { withStores: true, reads: {} });
    await setUp(bench);
    await useRate(bench, "USD", "2026-11-10", 1_080_000);
    await bench.rows(`INSERT INTO supplier_bank_account (id, organisation_id, supplier_id, iban, state, source) VALUES ('sba_r3known001', 'org_demogroup', 'sup_papouest1', $1, 'known', 'person')`, [KNOWN]);
    const add = (id: string, cents: number, currency: string, issued: string) => bench.rows(`INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, total_currency, issued_on, due_on, iban, file_key, source, stage, created_at)
      VALUES ($1, 'ent_cobalt01', 'sup_test12', $1, $2, $3, $4::date, '2026-11-20', 'BE00 0000 0001 0012', 'ent_cobalt01/x/scan.pdf', 'upload', 'to_approve', '2026-11-15T10:00:00+01:00')`, [id, cents, currency, issued]);
    await add("bill_r3usd00001", 120000, "USD", "2026-11-10");
    await add("bill_r3usd00002", 120000, "USD", "2026-10-01");
    await add("bill_r3usd00003", 50000, "USD", "2026-11-10");
  }, 300_000);
  afterAll(async () => bench?.close());

  it("R3-A a total correction keeps a foreign bill's currency; a euro total on it is refused", async () => {
    expect((await bench.call("marc", "PATCH", "/v1/bills/bill_r3usd00003", { ownTotal: { cents: 51000, currency: "USD" } })).status).toBe(200);
    expect(await one(`SELECT total_cents::int AS c, total_currency AS cur FROM bill WHERE id = 'bill_r3usd00003'`)).toEqual({ c: 51000, cur: "USD" });
    const euro = await bench.call("marc", "PATCH", "/v1/bills/bill_r3usd00003", { total: { cents: 47000, currency: "EUR" } });
    expect([euro.status, g(euro.body, "error.code")]).toEqual([400, "invalid"]);
    expect((await one(`SELECT total_currency AS cur FROM bill WHERE id = 'bill_r3usd00003'`))?.cur).toBe("USD");
  });

  it("R3-B1 the group view sums euros and names the bill with no rate", async () => {
    const group = await bench.call("marc", "GET", "/v1/group/payables?weeks=4");
    const cobalt = ((g(group.body, "entities") ?? []) as Array<{ entityId: string; weeks: Array<{ amount: { cents: number } }> }>).find((e) => e.entityId === "ent_cobalt01");
    const euro = Number((await one(`SELECT coalesce(sum(total_cents), 0)::int AS n FROM bill WHERE entity_id = 'ent_cobalt01' AND stage IN ('to_approve', 'to_pay') AND total_currency = 'EUR'
      AND due_on < date_trunc('week', '2026-11-17'::date) + interval '4 weeks'`))?.n);
    expect(cobalt?.weeks.reduce((s, w) => s + w.amount.cents, 0), group.text.slice(0, 300)).toBe(euro + 111111 + 47222); // $1,200.00 and $510.00 at 1.08
    expect(((g(group.body, "leftOut") ?? []) as Array<{ billId: string }>).map((b) => b.billId)).toEqual(["bill_r3usd00002"]);
  });

  it("R3-B2 the ageing export sums euros, names the bill with no rate and prints each bill's own amount", async () => {
    const ageing = await bench.call("marc", "GET", "/v1/entities/ent_cobalt01/payables/ageing?asOf=2026-11-17");
    expect(g(ageing.body, "leftOut")).toEqual(["bill_r3usd00002"]);
    const csv = unzip(await file(ageing.body))["open-bills.csv"] ?? "";
    expect(csv).toContain("bill_r3usd00001,TEST Fleurs Opale,bill_r3usd00001,1111.11,1200.00,USD,2026-11-10");
    expect(csv).toContain("bill_r3usd00002,TEST Fleurs Opale,bill_r3usd00002,,1200.00,USD,");
  });

  it("R3-B3 the table export carries each bill's euro value beside its own amount and currency", async () => {
    const table = (await file((await bench.call("marc", "POST", "/v1/tables/bills/export", { entityId: "ent_cobalt01" })).body)).toString("utf8");
    expect(table).toContain("bill_r3usd00001,ent_cobalt01,TEST Fleurs Opale,bill_r3usd00001,1111.11,1200.00,USD,2026-11-10");
  });

  it("R3-C a restart list that drops only the supplier, only the total or only the payment date is refused", async () => {
    for (const drop of ["supplier", "total", "paymentDate"]) {
      const res = await bench.call("marc", "PUT", "/v1/bill-rules", { restartList: ["supplier", "total", "iban", "paymentDate"].filter((f) => f !== drop) });
      expect([res.status, g(res.body, "error.code")], drop).toEqual([400, "invalid"]);
    }
  });

  it("R3-D an approved account is known: no new-account alert", async () => {
    await bench.rows(`INSERT INTO supplier_bank_account (id, organisation_id, supplier_id, iban, state, source) VALUES ('sba_r3approv01', 'org_demogroup', 'sup_papouest1', 'BE71 0961 2345 6769', 'approved', 'person')`);
    const got = await deliver(bench, mail([pdf("PO-R3-1.pdf", papeterie("PO-R3-1", "BE71 0961 2345 6769"))], fromPapeterie));
    expect(await bench.rows(`SELECT kind FROM bill_alert WHERE bill_id = $1 AND kind = 'new_bank_account'`, [got.billIds[0]])).toEqual([]);
  });

  it("R3-E a sender whose domain is a supplier's in several organisations gets this organisation's supplier", async () => {
    await bench.rows(`INSERT INTO supplier (id, organisation_id, name, email, email_domains, known_ibans) VALUES ('sup_zzlambert1', 'org_demogroup', 'Lambert Demo', 'billing@transports-lambert.example', '{transports-lambert.example}', '{}')`);
    const got = await deliver(bench, mail([pdf("TL-R3-1.pdf", facturXPdf({ ...DT_121, number: "TL-R3-1" }))], { from: "facturatie@transports-lambert.example" }));
    expect((await one(`SELECT supplier_id FROM bill WHERE id = $1`, [got.billIds[0]]))?.supplier_id).toBe("sup_zzlambert1");
  });

  it("R3-F1 a person of Lumen sees no Aurore bills address in the intake settings", async () => {
    expect(((g((await bench.call("sofia", "GET", "/v1/bill-intake")).body, "addresses") ?? []) as Array<{ entityId: string | null }>).filter((a) => a.entityId === "ent_aurore01")).toEqual([]);
  });

  it("R3-F2 a person of Lumen allowed to read the intake log sees no Aurore line in it", async () => {
    const off = registerRolePolicy({ name: "r3-test", decide: ({ session, action }) => (session.personId === "per_sofia001" && action === "manage_bill_intake" ? "allow" : "abstain") });
    try {
      const log = await bench.call("sofia", "GET", "/v1/bill-intake/log?purpose=bills");
      expect(log.status, log.text.slice(0, 200)).toBe(200);
      expect(((g(log.body, "lines") ?? []) as Array<{ entityId: string | null }>).filter((l) => l.entityId === "ent_aurore01")).toEqual([]);
      expect(Number((await one(`SELECT count(*)::int AS n FROM intake_mail WHERE entity_id = 'ent_aurore01'`))?.n), "control: Aurore lines exist").toBeGreaterThan(0);
    } finally {
      off();
    }
  });

  it("R3-G1 auto-submit holds a draft with an open red alert", async () => {
    expect((await bench.call("marc", "PUT", "/v1/bill-rules", { autoSubmit: "immediately" })).status).toBe(200);
    const red = await deliver(bench, mail([pdf("PO-R3-2.pdf", papeterie("PO-R3-2", "BE41 5390 0754 7035"))], fromPapeterie));
    expect((await one(`SELECT stage FROM bill WHERE id = $1`, [red.billIds[0]]))?.stage, "open red alert").toBe("to_check");
    await bench.rows(`UPDATE bill SET created_at = '2026-11-17T10:00:00+01:00' WHERE id = $1`, [red.billIds[0]]); // it is the supplier's latest bill
    redId = red.billIds[0] ?? "";
  });

  it("R3-G2 auto-submit holds a supplier whose last bill was corrected", async () => {
    expect((await bench.call("marc", "PATCH", `/v1/bills/${redId}`, { reference: "corrected" })).status).toBe(200);
    expect((await bench.call("marc", "PUT", "/v1/bill-rules", { autoSubmit: "after_1" })).status).toBe(200);
    const after = await deliver(bench, mail([pdf("PO-R3-3.pdf", papeterie("PO-R3-3"))], fromPapeterie));
    expect((await one(`SELECT stage FROM bill WHERE id = $1`, [after.billIds[0]]))?.stage, "last bill was corrected").toBe("to_check");
  });

  it("R3-G3 auto-submit leaves every import at to_check while its switch is off", async () => {
    const csv = Buffer.from(`supplier,number,total,issuedOn,dueOn,iban\nPapeterie Ouest,PO-R3-IMP,80.00,2026-11-16,2026-12-16,${KNOWN}`).toString("base64");
    const imported = await bench.call("marc", "POST", "/v1/bills/imports", { entityId: "ent_aurore01", kind: "bills", file: { fileName: "b.csv", contentType: "text/csv", contentBase64: csv } });
    expect((await one(`SELECT stage FROM bill WHERE id = $1`, [g(imported.body, "id")]))?.stage, "import switch off").toBe("to_check");
  });
});
