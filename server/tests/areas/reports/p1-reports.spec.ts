import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { count, expectRefused, expectStatus, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { AURORE, bodyOf, COBALT, DB, LUMEN, SPEND_BY_ENTITY, startReportsRig } from "./kit.js";
import type { ReportsRig, Run } from "./kit.js";

/** P1 rows REP-01, REP-02, REP-07, REP-08 of docs/spec/dashboards.md section 3, each asserting its "Check that can fail". */
const T = { timeout: TEST_TIMEOUT_MS };
let r: ReportsRig;
beforeAll(async () => {
  if (DB) r = await startReportsRig("svcrep1", ["marc", "camille", "accountant"]);
}, RIG_TIMEOUT_MS);
afterAll(async () => void (await r?.rig.close()), RIG_TIMEOUT_MS);

const run = async (who: string, definition: unknown) => {
  const a = await r.call(who, "POST", "/v1/reports/run", { definition });
  expectStatus(a, 200, `${who} runs a report`);
  return bodyOf<Run>(a);
};
const keys = (x: Run) => x.rows.map((row) => row.groups[0]?.key).sort();

describe.skipIf(!DB)("reports: P1 rows on the real service and the demo seed", () => {
  it("REP-01 a saved report reopened shows the same total as before saving; a report left unsaved is gone after a reload", T, async () => {
    const before = await run("marc", SPEND_BY_ENTITY);
    const saved = await r.call("marc", "POST", "/v1/reports", { title: "Spend by centre", definition: SPEND_BY_ENTITY, newDashboardName: "REP-01 check" });
    expectStatus(saved, 201, "Marc saves the report");
    const reopened = await r.call("marc", "GET", `/v1/reports/${bodyOf<{ id: string }>(saved).id}`);
    expectStatus(reopened, 200, "Marc reopens the report");
    const after = await run("marc", bodyOf<{ definition: unknown }>(reopened).definition);
    expect(after.total, "the same total as before saving").toEqual(before.total);
    expect(before.total.sum_amount, "a real, non-zero total").not.toEqual({ cents: 0, currency: "EUR" });
    await run("marc", { ...SPEND_BY_ENTITY, groupBy: ["supplier"] });
    const dash = bodyOf<{ dashboard: { id: string }; reports: Array<{ title: string }> }>(await r.call("marc", "GET", `/v1/dashboards/${bodyOf<{ dashboardId: string }>(saved).dashboardId}`));
    expect(dash.reports.map((x) => x.title), "the unsaved run left no report").toEqual(["Spend by centre"]);
    expect(count(r.rig, "SELECT count(*) FROM report WHERE created_by = 'per_marc0001'")).toBe(1);
  });

  it("REP-02 deleting \"Monthly close\" with 4 reports leaves 0 of those reports; \"Board pack\" keeps its 3", T, async () => {
    const make = async (name: string, n: number) => {
      const d = bodyOf<{ id: string }>(await r.call("marc", "POST", "/v1/dashboards", { name }));
      for (let i = 0; i < n; i += 1) expectStatus(await r.call("marc", "POST", "/v1/reports", { title: `${name} ${i + 1}`, definition: SPEND_BY_ENTITY, dashboardId: d.id }), 201, `report ${i + 1} on ${name}`);
      return d.id;
    };
    const close = await make("Monthly close", 4);
    const board = await make("Board pack", 3);
    const del = await r.call("marc", "DELETE", `/v1/dashboards/${close}`);
    expectStatus(del, 200, "Marc deletes Monthly close");
    expect(bodyOf<{ reportsDeleted: number }>(del).reportsDeleted, "the answer counts the reports it removed").toBe(4);
    expect(count(r.rig, `SELECT count(*) FROM report WHERE dashboard_id = '${close}'`), "0 of those reports left").toBe(0);
    const list = bodyOf<{ mine: Array<{ name: string }> }>(await r.call("marc", "GET", "/v1/dashboards"));
    expect(list.mine.map((d) => d.name)).not.toContain("Monthly close");
    expect(bodyOf<{ reports: unknown[] }>(await r.call("marc", "GET", `/v1/dashboards/${board}`)).reports, "Board pack keeps its 3").toHaveLength(3);
    expectRefused(await r.call("marc", "DELETE", `/v1/dashboards/${close}`), ["not_found"], "deleting it again");
    expectRefused(await r.call("marc", "DELETE", "/v1/dashboards/dsh_builtinspend01"), ["not_allowed"], "deleting a built-in dashboard");
  });

  it("REP-07 a dataset of an area not yet built is absent, never empty", T, async () => {
    const a = await r.call("camille", "GET", "/v1/reports/catalogue");
    expectStatus(a, 200, "Camille reads the catalogue");
    const datasets = bodyOf<{ datasets: Array<{ key: string; measures: unknown[]; dimensions: unknown[] }> }>(a).datasets;
    expect(datasets.map((d) => d.key).sort()).toEqual(["bills", "payments", "spending"]);
    for (const absent of ["pay_backs", "purchase_requests", "budgets", "trips"]) expect(datasets.map((d) => d.key)).not.toContain(absent);
    for (const d of datasets) expect(d.measures.length * d.dimensions.length, `${d.key} is not empty`).toBeGreaterThan(0);
    expectRefused(await r.call("camille", "POST", "/v1/reports/run", { definition: { ...SPEND_BY_ENTITY, dataset: "trips" } }), ["invalid"], "a report on an absent dataset");
  });

  it("REP-08 Camille's report of all centres shows Aurore only; Marc's shows Aurore, Lumen and Cobalt", T, async () => {
    expect(keys(await run("camille", SPEND_BY_ENTITY)), "Camille (member, Aurore)").toEqual([AURORE]);
    expect(keys(await run("marc", SPEND_BY_ENTITY)), "Marc (finance lead, whole group)").toEqual([AURORE, COBALT, LUMEN].sort());
    const widened = await run("camille", { ...SPEND_BY_ENTITY, filters: [{ field: "entity", op: "is", value: LUMEN }] });
    expect([widened.rows.length, widened.rowCount], "a filter on Lumen cannot widen Camille's scope").toEqual([0, 0]);
    const drill = await r.call("camille", "POST", "/v1/reports/drill", { definition: SPEND_BY_ENTITY, groups: { entity: LUMEN } });
    expect(bodyOf<{ count: number }>(drill).count, "a drill into Lumen holds nothing for Camille").toBe(0);
    expectRefused(await r.call("camille", "POST", "/v1/reports/run", { definition: { ...SPEND_BY_ENTITY, filters: [{ field: "entity_id OR 1=1", op: "is", value: "x" }] } }), ["invalid"], "a field outside the catalogue");
  });
});
