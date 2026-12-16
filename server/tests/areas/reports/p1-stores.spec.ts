import { V2 } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase } from "../../../src/core/index.js";
import { runScheduledExports } from "../../../src/areas/reports/jobs.js";
import { targetPorts } from "../../../src/areas/reports/usecases/export-targets.js";
import { count, expectRefused, expectStatus, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { bodyOf, DB, SPEND_BY_ENTITY, startReportsRig } from "./kit.js";
import type { ReportsRig } from "./kit.js";

/**
 * P1 rows REP-15, REP-19 and REP-21, on the REAL tables contract-fix-v2 added to migration 0003 (bb9fb48). A column
 * 0003 misreads makes the route answer 501 naming the table and Postgres's words (asStore), never a 500.
 */
const T = { timeout: TEST_TIMEOUT_MS };
let r: ReportsRig;
beforeAll(async () => {
  if (DB) r = await startReportsRig("svcrep3", ["marc", "camille"]);
}, RIG_TIMEOUT_MS);
afterAll(async () => void (await r?.rig.close()), RIG_TIMEOUT_MS);

describe.skipIf(!DB)("reports: P1 rows whose stores are missing in 0003", () => {
  it("SVC-REPORTS-001 the stores of section 5 now have their tables in 0003: their routes answer (no 501 for a missing store)", T, async () => {
    for (const [method, url] of [["GET", "/v1/scheduled-exports"], ["GET", "/v1/shares?subjectType=dashboard&subjectId=dsh_builtinspend01"]] as const) {
      const a = await r.call("marc", method, url);
      expect([a.status, /has no table yet/.test(a.text)], `${method} ${url}`).toEqual([200, false]);
    }
    const list = bodyOf<{ sharedWithMe: unknown; missing: Record<string, string> }>(await r.call("marc", "GET", "/v1/dashboards"));
    expect([list.sharedWithMe, list.missing], "shared-with-me is a list now").toEqual([[], {}]);
  });

  it("REP-15 a recipient's edit is refused; removing the share hides it at once", T, async () => {
    const d = bodyOf<{ id: string }>(await r.call("marc", "POST", "/v1/dashboards", { name: "Group spend" }));
    expectStatus(await r.call("marc", "POST", "/v1/reports", { title: "By centre", definition: SPEND_BY_ENTITY, dashboardId: d.id }), 201, "Marc adds a report");
    expectRefused(await r.call("camille", "POST", "/v1/shares", { subject: { type: "dashboard", id: d.id }, recipients: ["per_marc0001"], accessMode: "own_permissions" }), ["not_allowed", "not_found"], "Camille (scope Aurore) shares");
    const shared = await r.call("marc", "POST", "/v1/shares", { subject: { type: "dashboard", id: d.id }, recipients: ["per_camille1"], accessMode: "own_permissions" });
    expectStatus(shared, 201, "Marc shares with Camille");
    const seen = bodyOf<{ readOnly: boolean }>(await r.call("camille", "GET", `/v1/dashboards/${d.id}`));
    expect(seen.readOnly, "Camille sees it read-only").toBe(true);
    expect(bodyOf<{ sharedWithMe: Array<{ id: string }> }>(await r.call("camille", "GET", "/v1/dashboards")).sharedWithMe.map((x) => x.id)).toEqual([d.id]);
    expectRefused(await r.call("camille", "PATCH", `/v1/dashboards/${d.id}`, { name: "Mine now", version: 1 }), ["not_allowed"], "Camille edits the shared dashboard");
    const shareId = bodyOf<{ shares: Array<{ id: string }> }>(shared).shares[0]?.id ?? "";
    expectStatus(await r.call("camille", "DELETE", `/v1/shares/${shareId}`), 200, "Camille removes the share from her list");
    expectRefused(await r.call("camille", "GET", `/v1/dashboards/${d.id}`), ["not_found"], "the dashboard is hidden at once");
    expectStatus(await r.call("marc", "GET", `/v1/dashboards/${d.id}`), 200, "the sharer's copy stays");
  });

  it("REP-19 a wrong SFTP password fails \"Test connection\" before saving", T, async () => {
    const saved = targetPorts.tester;
    targetPorts.tester = { execute: async (t) => (t.secret === "right-password" ? { ok: true, hostKeySha256: "SHA256:fixture" } : { ok: false, reason: "authentication failed" }) };
    targetPorts.sealer = { execute: async (plain) => `sealed:${[...plain].reverse().join("")}` };
    try {
      const body = { kind: "sftp", name: "Cabinet SFTP", host: "sftp.cabinet.example", port: 22, userName: "tramp", folder: "/in", secret: "wrong-password" };
      const refused = await r.call("marc", "POST", "/v1/export-targets", body);
      expect([refused.status, bodyOf<{ error: { code: string; message: string } }>(refused).error], "a wrong password").toEqual([502, { code: "upstream_down", message: "Test connection failed: authentication failed" }]);
      expect(count(r.rig, "SELECT count(*) FROM export_target"), "nothing saved").toBe(0);
      const ok = await r.call("marc", "POST", "/v1/export-targets", { ...body, secret: "right-password" });
      expectStatus(ok, 201, "the right password");
      expect(ok.text).not.toMatch(/right-password|"secret"|password|privateKey/);
      expect(bodyOf<{ secretLast4: string }>(ok).secretLast4).toBe("word");
      expect((await r.call("marc", "GET", "/v1/export-targets")).text).not.toMatch(/right-password|sealed:|"secret"/);
    } finally {
      targetPorts.tester = saved;
    }
  });

  it("REP-21 two job workers at the same due time produce one run, not two", T, async () => {
    const created = await r.call("marc", "POST", "/v1/scheduled-exports", {
      name: "AP aging for the accountant", source: { kind: "dataset", dataset: "ap_aging_detailed" }, content: "raw",
      destination: { kind: "people", recipientPersonIds: ["per_account1"] }, schedule: { kind: "monthly", day: 1, time: "07:00" }, notifyOn: "failed",
    });
    expectStatus(created, 201, "Marc schedules the AP aging export");
    const e = bodyOf<{ id: string; nextRunAt: string }>(created);
    expect(e.nextRunAt, "next run: 1 Dec 07:00 Brussels").toBe("2026-12-01T07:00:00+01:00");
    expectRefused(await r.call("marc", "POST", "/v1/scheduled-exports", { name: "Leak", source: { kind: "dataset", dataset: "bills" }, destination: { kind: "people", recipientPersonIds: ["x@outside.example"] }, schedule: { kind: "daily", time: "07:00" } }), ["invalid"], "an outside address");
    const db = openDatabase(r.rig.env, () => undefined);
    if (db === null) throw new Error("no database");
    const job = { db, ports: r.rig.ports, log: () => undefined };
    const at = { now: "2026-12-01T07:00:20+01:00", today: "2026-12-01" };
    const [a, b] = await Promise.all([runScheduledExports(job, at), runScheduledExports(job, at)]);
    await db.close();
    expect(a.claimed + b.claimed, "one worker claimed the due time").toBe(1);
    expect(count(r.rig, `SELECT count(*) FROM export_run WHERE scheduled_export_id = '${e.id}'`), "one run, not two").toBe(1);
    expect(r.rig.sql(`SELECT to_char(next_run_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD HH24:MI') FROM scheduled_export WHERE id = '${e.id}'`)[0]?.[0]).toBe("2027-01-01 07:00");
  });

  it("SVC-REPORTS-002 every route of v2-reports answers on the served service; only the use cases not built this round answer 501, each naming itself", T, async () => {
    const notBuilt = new Set(["getWarehouse", "createWarehouseCredential", "deleteWarehouseCredential", "getExportFields", "setExportFields", "suggestTableFilters"]);
    // testExportTarget: 404 for an unknown target (the core's scope step); 501 naming the stored-secret seam for a real one.
    const wrong: string[] = [];
    for (const route of V2.v2RoutesOfFile("v2-reports")) {
      const prefix: Record<string, string> = { dashboardId: "dsh", reportId: "rpt", shareId: "shr", exportId: "sxp", targetId: "xtg", viewId: "svw", insightId: "ins", appId: "swa", credentialId: "whc" };
      const url = route.path.replace(/\{([A-Za-z]+)\}/g, (_m, p: string) => (p === "tableKey" ? "bills" : p === "dataType" ? "spending" : `${prefix[p] ?? "x"}_svcreports0001`));
      const a = await r.call("marc", route.method, url, route.method === "GET" || route.method === "DELETE" ? undefined : {});
      const is501 = a.status === 501;
      // A not-built route with a path id answers 404 for an unknown id (the core's scope step runs first): that is right.
      const unknownId = notBuilt.has(route.operationId) && a.status === 404 && /\{[A-Za-z]+Id\}/.test(route.path);
      if (is501 !== notBuilt.has(route.operationId) && !unknownId) wrong.push(`${route.operationId} -> ${a.status} ${a.text.slice(0, 200)}`);
      if (is501 && !/has no table yet|not built yet by svc-reports|stored-secret seam|svc-reports schema list/.test(a.text)) wrong.push(`${route.operationId}: a 501 that names no store and no use case`);
    }
    expect(wrong).toEqual([]);
  });
});
