import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guardSummary } from "../../../src/areas/reports/summary-guard.js";
import type { ReportResult } from "../../../src/areas/reports/engine/run.js";
import { expectStatus, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { bodyOf, DB, SPEND_BY_ENTITY, startReportsRig } from "./kit.js";
import type { ReportsRig, Run } from "./kit.js";

/** P1 rows REP-32, REP-28 and REP-09 of docs/spec/dashboards.md section 3, each asserting its "Check that can fail". */
const T = { timeout: TEST_TIMEOUT_MS };
let r: ReportsRig;
beforeAll(async () => {
  if (DB) r = await startReportsRig("svcrep2", ["marc", "camille"]);
}, RIG_TIMEOUT_MS);
afterAll(async () => void (await r?.rig.close()), RIG_TIMEOUT_MS);

/** A result totalling €7,706.13 over 6 records, as the recorded answer of section 9 names it. */
const recorded: ReportResult = {
  dataset: "spending",
  measures: [{ key: "sum_amount", label: "Total", money: true }],
  groupBy: [{ key: "entity", label: "Entity" }],
  rows: [{ groups: [{ dimension: "entity", key: "ent_aurore01", label: "Centre Aurore" }], period: null, values: { sum_amount: { cents: 770613, currency: "EUR" } }, records: 6 }],
  total: { sum_amount: { cents: 770613, currency: "EUR" } },
  rowCount: 6,
  truncated: false,
  emptyWhy: null,
};

describe("REP-09 the AI's summary is shown only when every number of it is in the result (no database needed)", () => {
  it("REP-09 every number in the summary appears in the result table, else the summary is withheld and the table shown", () => {
    const wrong = guardSummary("Aurore spent €9,999.00 on 6 payments.", recorded);
    expect(wrong, "a recorded AI answer saying €9,999.00 over a result totalling €7,706.13").toEqual({ summary: null, withheld: true, unmatched: ["€9,999.00"] });
    const right = guardSummary("Centre Aurore: €7,706.13 over 6 payments.", recorded);
    expect(right).toEqual({ summary: "Centre Aurore: €7,706.13 over 6 payments.", withheld: false, unmatched: [] });
    expect(guardSummary("Aurore: 7.706,13 EUR.", recorded).withheld, "the same figure in Belgian writing holds").toBe(false);
    expect(guardSummary("Aurore: €7,706.14.", recorded).withheld, "one cent off is withheld").toBe(true);
  });
});

describe.skipIf(!DB)("reports: P1 rows REP-32 and REP-28 on the real service and the demo seed", () => {
  it("REP-32 Camille's Home shows 6 items, €7,706.13 on the demo seed, the same as her iPhone To do", T, async () => {
    const a = await r.call("camille", "GET", "/v1/todo");
    expectStatus(a, 200, "Camille opens her To do (the web Home reads the same request)");
    const todo = bodyOf<{ waiting: { count: number; total: { cents: number } }; entities: Array<{ id: string }> }>(a);
    expect([todo.waiting.count, todo.waiting.total.cents]).toEqual([6, 770613]);
    expect(todo.entities.map((e) => e.id), "no Lumen row").toEqual(["ent_aurore01"]);
  });

  it("REP-28 Delvaux €1,633.46 due 12 Dec shows in \"Not yet due\" as of 17 Nov", T, async () => {
    const a = await r.call("camille", "GET", "/v1/reports/ap-aging?asOf=2026-11-17&detail=true");
    expectStatus(a, 200, "Camille opens AP aging, detailed");
    const delvaux = bodyOf<{ bills: Array<{ billId: string; bucket: string; dueOn: string; amount: { cents: number } }> }>(a).bills.find((b) => b.billId === "bill_dt2026118");
    expect(delvaux).toMatchObject({ bucket: "not_yet_due", dueOn: "2026-12-12", amount: { cents: 163346 } });
    const later = bodyOf<{ bills: Array<{ billId: string; bucket: string }> }>(await r.call("camille", "GET", "/v1/reports/ap-aging?asOf=2026-12-20&detail=true"));
    expect(later.bills.find((b) => b.billId === "bill_dt2026118")?.bucket, "8 days past due on 20 Dec").toBe("days_1_30");
    const summary = bodyOf<{ suppliers: Array<{ supplier: { name: string }; buckets: Record<string, { cents: number }> }> }>(await r.call("camille", "GET", "/v1/reports/ap-aging?asOf=2026-11-17"));
    const row = summary.suppliers.find((s) => s.supplier.name.startsWith("Delvaux"));
    expect(row?.buckets.not_yet_due?.cents, "the summary row of Delvaux").toBeGreaterThanOrEqual(163346);
    const zip = await r.call("camille", "GET", "/v1/reports/ap-aging/zip?asOf=2026-11-17");
    expectStatus(zip, 200, "Camille downloads the ZIP of the two CSVs");
    expect(bodyOf<{ fileName: string; link: { url: string } }>(zip)).toMatchObject({ fileName: "ap-aging-2026-11-17.zip" });
  });

  it("REP-09 on the engine: a summary quoting a real result's total is shown; one with an extra figure is withheld", T, async () => {
    const a = await r.call("camille", "POST", "/v1/reports/run", { definition: SPEND_BY_ENTITY });
    const result = bodyOf<Run>(a) as unknown as ReportResult;
    const total = result.total.sum_amount;
    if (total === undefined || typeof total === "number") throw new Error("no money total");
    const euros = `€${(total.cents / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 })}`;
    expect(guardSummary(`Aurore spent ${euros}.`, result).withheld, euros).toBe(false);
    expect(guardSummary(`Aurore spent ${euros}, up 12% on 1,234 payments.`, result).withheld).toBe(true);
  });

  it("REP-29 a built-in view cannot be renamed or deleted; Camille never receives Marc's view and cannot change it", T, async () => {
    const made = await r.call("marc", "POST", "/v1/views", { tableKey: "bills", name: "Marc, to pay", filters: [{ field: "stage", op: "is", value: "to_pay" }], isDefault: true });
    expectStatus(made, 201, "Marc saves a view of Bills");
    const marcView = bodyOf<{ id: string }>(made).id;
    const camille = bodyOf<{ views: Array<{ id: string; builtIn: boolean }> }>(await r.call("camille", "GET", "/v1/views?tableKey=bills"));
    expect(camille.views.map((v) => v.id), "Camille sees the built-in view only").not.toContain(marcView);
    const builtIn = camille.views.find((v) => v.builtIn)?.id ?? "";
    expect((await r.call("camille", "PATCH", `/v1/views/${marcView}`, { name: "Mine" })).status, "Marc's view, for Camille").toBe(404);
    expect((await r.call("marc", "PATCH", `/v1/views/${builtIn}`, { name: "Renamed" })).status, "renaming a built-in view").toBe(403);
    expect((await r.call("marc", "DELETE", `/v1/views/${builtIn}`)).status, "deleting a built-in view").toBe(403);
    expectStatus(await r.call("marc", "DELETE", `/v1/views/${marcView}`), 200, "Marc deletes his own view");
  });
});
