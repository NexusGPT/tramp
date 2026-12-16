/**
 * Lane svc-bills-intake, Done-when 1 (second half): the P1 rows of docs/spec/bill-pay.md section 3 that the READ of
 * a bill file decides: BILL-11, BILL-18, BILL-22, BILL-24. Each test is named by its id and asserts its "Check that
 * can fail" cell. Expected values come from the spec rows, the test files and the demo seed.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { dueFromTerms } from "../../../src/areas/bills-intake/domain/due-date.js";
import { finishDraft, startDraft } from "../../../src/areas/bills-intake/intake/draft.js";
import { billsSql } from "../../../src/areas/bills-intake/store.js";

import { eur, fixtureBytes, g, dbDescribe, startBench, values } from "./bench.js";
import type { Bench } from "./bench.js";
import { facturXPdf, DT_121, ublXml } from "./einvoice-files.js";
import { AURORE, AURORE_ADDRESS, DELVAUX, deliver, mail, ORG, pdf, setUp } from "./mail-kit.js";

const reads = {
  "bad-iban": values({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-140", total: eur(5000), date: "2026-11-16", iban: "BE68 5390 0754 7035" }),
  "no-due": values({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-118B", total: eur(7000), date: "2026-11-12", iban: "BE68 5390 0754 7034" }),
  photo: values({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-150", total: eur(8000), date: "2026-11-16", iban: "BE68 5390 0754 7034" }),
  quiet: values({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-170", total: eur(7000), date: "2026-11-12", iban: "BE68 5390 0754 7034" }),
  "no-key": values({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-160", total: eur(6000), date: "2026-11-16", iban: "BE68 5390 0754 7034" }),
};
const lines = (b: Bench, billId: string) => b.rows(`SELECT amount_cents::int AS cents, description FROM bill_line WHERE bill_id = $1 ORDER BY position`, [billId]);
const readEvent = async (b: Bench, billId: string) => {
  const res = await b.call("marc", "GET", `/v1/bills/${billId}/activity`);
  expect(res.status, res.text).toBe(200);
  return ((g(res.body, "events") ?? []) as Array<{ action: string; detail: Record<string, unknown> }>).find((e) => e.action === "readBillFile");
};

dbDescribe("bill-pay P1: the read of a bill file", () => {
  let bench: Bench;
  beforeAll(async () => {
    bench = await startBench("bills_p1_read", { withStores: true, reads });
    await setUp(bench);
  }, 300_000);
  afterAll(async () => bench?.close());

  it("BILL-11 a Factur-X PDF of €412.00 gives a draft of €412.00 with its lines and no engine call", async () => {
    const calls = bench.readerCalls();
    const handled = await deliver(bench, mail([pdf("DT-2026-121.pdf", facturXPdf(DT_121))]));
    const bill = (await bench.rows(`SELECT total_cents::int AS total, vat_cents::int AS vat, iban FROM bill WHERE id = $1`, [handled.billIds[0]]))[0];
    expect(bill).toEqual({ total: 41200, vat: 7150, iban: "BE68 5390 0754 7034" });
    expect(await lines(bench, handled.billIds[0]!)).toEqual([{ cents: 20000, description: "Transport Liege - Namur, 14 Nov" }, { cents: 14050, description: "Waiting time, 2 hours" }]);
    expect(bench.readerCalls(), "no engine call for an e-invoice").toBe(calls);
    const ubl = await deliver(bench, mail([{ fileName: "DT-2026-122.xml", contentType: "application/xml", bytes: new Uint8Array(Buffer.from(ublXml({ ...DT_121, number: "DT-2026-122" }))) }]));
    expect((await bench.rows(`SELECT total_cents::int AS t FROM bill WHERE id = $1`, [ubl.billIds[0]]))[0]?.t, "Peppol UBL too").toBe(41200);
    expect(bench.readerCalls()).toBe(calls);
  });

  it("BILL-11 a read IBAN with a wrong checksum goes to the person", async () => {
    const handled = await deliver(bench, mail([pdf("DT-2026-140.pdf", fixtureBytes("bad-iban"))]));
    const event = await readEvent(bench, handled.billIds[0]!);
    expect(event?.detail.toCheck).toEqual(["iban"]);
    const good = await deliver(bench, mail([pdf("DT-2026-150.pdf", fixtureBytes("photo"))]));
    expect((await readEvent(bench, good.billIds[0]!))?.detail.toCheck, "control: a right checksum").toEqual([]);
  });

  it("BILL-18 editing a draft during the read stops the read and keeps the person's values", async () => {
    const client = await bench.db.pool.connect();
    try {
      const sql = billsSql(client);
      const file = { fileName: "DT-2026-150.pdf", contentType: "application/pdf", bytes: fixtureBytes("photo") };
      const draft = await startDraft(sql, bench.ports, { organisationId: ORG, entityId: AURORE, supplierId: DELVAUX, file, origin: "mailbox", createdBy: null, now: "2026-11-17T09:00:00+01:00" });
      const edit = await bench.call("camille", "PATCH", `/v1/bills/${draft.billId}`, { number: "CAMILLE-1" });
      expect([edit.status, g(edit.body, "number"), g(edit.body, "amount")], `Camille corrects the draft: ${edit.text.slice(0, 200)}`).toEqual([200, "CAMILLE-1", null]);
      expect(await finishDraft(sql, bench.ports, draft), "the person edited during the read").toBe("stopped");
      expect((await bench.rows(`SELECT number, total_cents FROM bill WHERE id = $1`, [draft.billId]))[0]).toEqual({ number: "CAMILLE-1", total_cents: null });
      const quiet = await startDraft(sql, bench.ports, { organisationId: ORG, entityId: AURORE, supplierId: DELVAUX, file: { ...file, fileName: "DT-2026-170.pdf", bytes: fixtureBytes("quiet") }, origin: "mailbox", createdBy: null, now: "2026-11-17T09:00:00+01:00" });
      expect(await finishDraft(sql, bench.ports, quiet), "control: no edit, the read lands").toBe("applied");
      expect((await bench.rows(`SELECT number FROM bill WHERE id = $1`, [quiet.billId]))[0]?.number).toBe("DT-2026-170");
    } finally {
      client.release();
    }
  });

  it("BILL-22 with no AI key the lines show 'needs an AI key' and stay empty", async () => {
    await bench.rows(`UPDATE ai_setting SET key_state = 'missing' WHERE organisation_id = $1`, [ORG]);
    const calls = bench.readerCalls();
    const restore = () => bench.rows(`UPDATE ai_setting SET key_state = 'works' WHERE organisation_id = $1`, [ORG]);
    const { handled, control } = await (async () => {
      try {
        const first = await deliver(bench, mail([pdf("DT-2026-160.pdf", fixtureBytes("no-key"))]), AURORE_ADDRESS);
        return { handled: first, control: await deliver(bench, mail([pdf("DT-2026-123.pdf", facturXPdf({ ...DT_121, number: "DT-2026-123" }))])) };
      } finally {
        await restore();
      }
    })();
    expect(handled.outcome).toBe("drafts");
    expect(await lines(bench, handled.billIds[0]!)).toEqual([]);
    expect((await bench.rows(`SELECT total_cents, number FROM bill WHERE id = $1`, [handled.billIds[0]]))[0]).toEqual({ total_cents: null, number: null });
    expect((await readEvent(bench, handled.billIds[0]!))?.detail.note).toBe("needs an AI key");
    expect(bench.readerCalls(), "no engine call without a key").toBe(calls);
    expect((await lines(bench, control.billIds[0]!)).length, "control: an e-invoice still reads without a key").toBe(2);
  });

  it("BILL-24 issued 12 Nov with '30 days' gives due 12 Dec", async () => {
    expect(dueFromTerms("2026-11-12", 30)).toBe("2026-12-12");
    const handled = await deliver(bench, mail([pdf("DT-2026-118B.pdf", fixtureBytes("no-due"))]));
    expect((await bench.rows(`SELECT due_on::text AS due FROM bill WHERE id = $1`, [handled.billIds[0]]))[0]?.due).toBe("2026-12-12");
    const j1 = await deliver(bench, mail([pdf("DT-2026-124.pdf", facturXPdf({ ...DT_121, number: "DT-2026-124" }))]));
    expect((await bench.rows(`SELECT due_on::text AS due FROM bill WHERE id = $1`, [j1.billIds[0]]))[0]?.due, "J1: issued 14 Nov").toBe("2026-12-14");
  });
});
