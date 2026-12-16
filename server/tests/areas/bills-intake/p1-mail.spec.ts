/**
 * Lane svc-bills-intake, Done-when 1 (first half): the P1 rows of docs/spec/bill-pay.md section 3 that a bill mail
 * decides: BILL-01, BILL-03, BILL-05, BILL-14, BILL-25, BILL-72, BILL-73. Each test is named by its id and asserts
 * its "Check that can fail" cell. Expected values come from the spec rows and the demo seed, never from the service.
 */
import { afterAll, beforeAll, expect, it } from "vitest";

import { eur, fixtureBytes, g, dbDescribe, startBench, values } from "./bench.js";
import type { Bench } from "./bench.js";
import { facturXPdf, DT_121 } from "./einvoice-files.js";
import { AURORE, COBALT, DELVAUX, deliver, mail, pdf, setUp, SHARED_ADDRESS } from "./mail-kit.js";

const NEW_IBAN = "BE34 0019 9471 8821"; // Delvaux's new account on DT-2026-118 in the seed
const reads = {
  "same-file": values({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-130", total: eur(15000), date: "2026-11-16", iban: "BE71 0961 2345 6760" }),
  "new-iban": values({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-131", total: eur(20000), date: "2026-11-16", iban: NEW_IBAN }),
  "known-iban": values({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-132", total: eur(21000), date: "2026-11-16", iban: "BE71 0961 2345 6760" }),
  shared: values({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-133", total: eur(9000), date: "2026-11-16", iban: "BE71 0961 2345 6760" }),
  blank: values({}),
};
const bills = async (b: Bench) => Number((await b.rows(`SELECT count(*)::int AS n FROM bill`))[0]?.n);

dbDescribe("bill-pay P1: the mail decides", () => {
  let bench: Bench;
  beforeAll(async () => {
    bench = await startBench("bills_p1_mail", { withStores: true, reads });
    await setUp(bench);
  }, 300_000);
  afterAll(async () => bench?.close());

  it("BILL-01 a mail to Aurore's address gives a draft with entity Centre Aurore", async () => {
    const handled = await deliver(bench, mail([pdf("DT-2026-121.pdf", facturXPdf(DT_121))]));
    expect(handled.outcome).toBe("drafts");
    expect(handled.billIds).toHaveLength(1);
    const row = (await bench.rows(`SELECT e.name, b.stage, b.number, b.intake_mail_id FROM bill b JOIN entity e ON e.id = b.entity_id WHERE b.id = $1`, [handled.billIds[0]]))[0];
    expect(row).toEqual({ name: "Centre Aurore", stage: "to_check", number: "DT-2026-121", intake_mail_id: handled.intakeMailId });
  });

  it("BILL-03 an unknown sender with 'known senders only' lands in the log as filtered, with no draft", async () => {
    const set = await bench.call("marc", "PUT", "/v1/bill-intake", { senderFilter: "known" });
    expect([set.status, g(set.body, "settings.senderFilter")], set.text.slice(0, 200)).toEqual([200, "known"]);
    const before = await bills(bench);
    const handled = await deliver(bench, mail([pdf("EB-5602.pdf", fixtureBytes("same-file"))], { from: "billing@elec-benelux-payments.example" }));
    expect(handled.outcome).toBe("filtered");
    expect(handled.billIds).toEqual([]);
    expect(await bills(bench)).toBe(before);
    const line = await bench.rows(`SELECT outcome FROM intake_mail WHERE sender = 'billing@elec-benelux-payments.example'`);
    expect(line).toEqual([{ outcome: "filtered" }]);
  });

  it("BILL-05 the same PDF mailed twice gives one draft and one 'duplicate file' log line", async () => {
    const before = await bills(bench);
    const first = await deliver(bench, mail([pdf("DT-2026-130.pdf", fixtureBytes("same-file"))]));
    const second = await deliver(bench, mail([pdf("DT-2026-130 (copy).pdf", fixtureBytes("same-file"))]));
    expect([first.outcome, second.outcome]).toEqual(["drafts", "duplicate"]);
    expect(await bills(bench)).toBe(before + 1);
    expect(second.reason ?? "").toContain("duplicate file");
    const lines = await bench.rows(`SELECT outcome FROM intake_mail WHERE outcome = 'duplicate'`);
    expect(lines).toHaveLength(1);
  });

  it("BILL-14 the filter 'Skipped' shows only filtered, duplicate and unreadable lines", async () => {
    // The log holds BILL-01's and BILL-05's drafts, BILL-03's filtered and BILL-05's duplicate line; add an unreadable one.
    expect((await deliver(bench, mail([pdf("blank.pdf", fixtureBytes("blank"))]))).outcome).toBe("unreadable");
    const res = await bench.call("marc", "GET", `/v1/bill-intake/log?purpose=bills&outcome=skipped`);
    expect(res.status, res.text).toBe(200);
    const outcomes = ((g(res.body, "lines") ?? []) as Array<{ outcome: string }>).map((l) => l.outcome);
    expect(new Set(outcomes)).toEqual(new Set(["filtered", "duplicate", "unreadable"]));
    const all = await bench.call("marc", "GET", `/v1/bill-intake/log?purpose=bills`);
    expect(((g(all.body, "lines") ?? []) as unknown[]).length).toBeGreaterThan(outcomes.length);
  });

  it("BILL-25 a shared-address mail from Delvaux lands in Aurore, Delvaux's default", async () => {
    const handled = await deliver(bench, mail([pdf("DT-2026-133.pdf", fixtureBytes("shared"))], { to: [SHARED_ADDRESS.address] }), SHARED_ADDRESS);
    expect((await bench.rows(`SELECT entity_id FROM bill WHERE id = $1`, [handled.billIds[0]]))[0]?.entity_id).toBe(AURORE);
    await bench.rows(`UPDATE supplier SET default_entity_id = $2 WHERE id = $1`, [DELVAUX, COBALT]);
    const control = await deliver(bench, mail([pdf("DT-2026-134.pdf", facturXPdf({ ...DT_121, number: "DT-2026-134" }))], { to: [SHARED_ADDRESS.address] }), SHARED_ADDRESS);
    await bench.rows(`UPDATE supplier SET default_entity_id = $2 WHERE id = $1`, [DELVAUX, AURORE]);
    expect((await bench.rows(`SELECT entity_id FROM bill WHERE id = $1`, [control.billIds[0]]))[0]?.entity_id, "control: the default, not the last bill, decides").toBe(COBALT);
  });

  it("BILL-72 Delvaux's new IBAN shows a red alert", async () => {
    const fresh = await deliver(bench, mail([pdf("DT-2026-131.pdf", fixtureBytes("new-iban"))]));
    const alerts = await bench.rows(`SELECT kind, severity FROM bill_alert WHERE bill_id = $1 AND kind = 'new_bank_account'`, [fresh.billIds[0]]);
    expect(alerts).toEqual([{ kind: "new_bank_account", severity: "red" }]);
    const known = await deliver(bench, mail([pdf("DT-2026-132.pdf", fixtureBytes("known-iban"))]));
    expect(await bench.rows(`SELECT kind FROM bill_alert WHERE bill_id = $1 AND kind = 'new_bank_account'`, [known.billIds[0]]), "control: the known account").toEqual([]);
  });

  it("BILL-73 dismissing red with no reason answers invalid", async () => {
    await bench.rows(`INSERT INTO bill_alert (id, organisation_id, bill_id, kind, severity, detail) VALUES ('bla_p1test0073', 'org_demogroup', 'bill_dt2026118', 'new_bank_account', 'red', 'BE34 0019 9471 8821 is new')`);
    const url = `/v1/bills/bill_dt2026118/alerts/bla_p1test0073/dismiss`;
    for (const body of [{}, { reason: "" }, { reason: "   " }]) {
      const res = await bench.call("marc", "POST", url, body);
      expect([res.status, g(res.body, "error.code")], JSON.stringify(body)).toEqual([400, "invalid"]);
    }
    expect((await bench.rows(`SELECT dismissed_at FROM bill_alert WHERE id = 'bla_p1test0073'`))[0]?.dismissed_at).toBeNull();
    const ok = await bench.call("marc", "POST", url, { reason: "Called Delvaux on its known number" });
    expect(ok.status, ok.text).toBe(200);
    expect((await bench.rows(`SELECT dismissed_by FROM bill_alert WHERE id = 'bla_p1test0073'`))[0]?.dismissed_by).toBe("per_marc0001");
  });
});
