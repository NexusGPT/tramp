/**
 * The third read's last gaps (plan-v2/review-svc-bills-intake-tests-3.md), each a check that can fail: a correction in
 * another currency than the bill's is refused and changes nothing (bill-pay.md:525); a changed ownTotal restarts
 * approvals; the ageing export's per-supplier sums (ageing-by-supplier.csv) are euro values with the no-rate bill left out.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { dbDescribe, g, startBench } from "./bench.js";
import type { Bench } from "./bench.js";
import { useRate } from "./fx-kit.js";
import { unzip } from "./zip-kit.js";

dbDescribe("review round 4: a bill's currency, ownTotal restarts, ageing sums", () => {
  let bench: Bench;
  const one = async (text: string, v: unknown[] = []) => (await bench.rows(text, v))[0];
  beforeAll(async () => {
    bench = await startBench("bills_review_r4", { withStores: true, reads: {} });
    await useRate(bench, "USD", "2026-11-10", 1_080_000);
    const add = (id: string, cents: number, currency: string, issued: string) => bench.rows(`INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, total_currency, issued_on, due_on, iban, file_key, source, stage, created_at)
      VALUES ($1, 'ent_cobalt01', 'sup_test11', $1, $2, $3, $4::date, '2026-11-20', 'BE00 0000 0001 0011', 'ent_cobalt01/x/scan.pdf', 'upload', 'to_approve', '2026-11-15T10:00:00+01:00')`, [id, cents, currency, issued]);
    await add("bill_r4usd00001", 120000, "USD", "2026-11-10");
    await add("bill_r4usd00002", 120000, "USD", "2026-10-01");
    await add("bill_r4eur00001", 30000, "EUR", "2026-11-10");
    await add("bill_r4usd00003", 50000, "USD", "2026-11-10");
  }, 300_000);
  afterAll(async () => bench?.close());

  it("R4-1 an ownTotal in another currency than the bill's is refused and changes nothing", async () => {
    const res = await bench.call("marc", "PATCH", "/v1/bills/bill_r4usd00003", { ownTotal: { cents: 47000, currency: "EUR" } });
    expect([res.status, g(res.body, "error.code")]).toEqual([400, "invalid"]);
    expect(await one(`SELECT total_cents::int AS c, total_currency AS cur FROM bill WHERE id = 'bill_r4usd00003'`)).toEqual({ c: 50000, cur: "USD" });
  });

  it("R4-2 a changed ownTotal restarts the bill's approvals", async () => {
    await bench.rows(`INSERT INTO approval (id, entity_id, bill_id, person_id, step, verdict, warnings_shown, at, reset) VALUES ('apr_r4step1001', 'ent_cobalt01', 'bill_r4usd00003', 'per_marc0001', 1, 'approved', '{}', now(), false)`);
    expect((await bench.call("marc", "PATCH", "/v1/bills/bill_r4usd00003", { ownTotal: { cents: 51000, currency: "USD" } })).status).toBe(200);
    expect(await one(`SELECT reset FROM approval WHERE id = 'apr_r4step1001'`)).toEqual({ reset: true });
  });

  it("R4-3 the ageing export's per-supplier sums are euro values; the bill with no rate is left out and named", async () => {
    const ageing = await bench.call("marc", "GET", "/v1/entities/ent_cobalt01/payables/ageing?asOf=2026-11-17");
    const url = String(g(ageing.body, "download.url")).replace(/^https?:\/\/[^/]+/, "");
    const summary = unzip((await bench.app.inject({ method: "GET", url })).rawPayload)["ageing-by-supplier.csv"] ?? "";
    // TEST Mobilier Nova's open bills: $1,200.00 and $510.00 at 1.08 (€1,111.11 and €472.22) and €300.00, all due 20 Nov, not yet due on 17 Nov.
    expect(summary).toContain("TEST Mobilier Nova,1883.33,0.00,0.00,0.00,0.00");
    expect(summary).toContain("not in these euro sums, no ECB rate: bill_r4usd00002");
  });
});
