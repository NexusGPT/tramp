/**
 * Lane svc-bills-intake on a database still at migration 0003 (0004, the version 1 extensions, not run): a request
 * whose column is not built answers 501 not_built NAMING it (wave notes: never an empty list, a 404 or a 409 that
 * hides the gap), and a bills mail is left for the next run (null), never half-made.
 */
import { afterAll, beforeAll, expect, it } from "vitest";

import { fixtureBytes, g, dbDescribe, startBench, values } from "./bench.js";
import type { Bench } from "./bench.js";
import { AURORE_ADDRESS, deliver, mail, pdf } from "./mail-kit.js";

dbDescribe("v2-bills-intake on a database still at migration 0003", () => {
  let bench: Bench;
  beforeAll(async () => {
    bench = await startBench("bills_gaps", { withStores: false, reads: { one: values({ supplier: "Delvaux Transport & Logistique BVBA", invoiceNumber: "DT-2026-190" }) } });
  }, 300_000);
  afterAll(async () => bench?.close());

  it("SVC-BI-06 a missing store or column answers 501 naming it", async () => {
    const file = { fileName: "note.pdf", contentType: "application/pdf", contentBase64: Buffer.from("bills-fixture:one").toString("base64") };
    const cases: Array<[string, string, unknown, string]> = [
      ["POST", "/v1/bills/bill_eb5521000/hold", {}, "held"],
      ["POST", "/v1/bills/bill_dt2026118/documents", { file, role: "supporting" }, "bill_id"],
      ["POST", "/v1/bills/bill_eb5521000/archive", { reason: "a duplicate of EB-5521" }, "archived"],
    ];
    for (const [method, path, body, named] of cases) {
      const res = await bench.call("marc", method, path, body);
      expect([res.status, g(res.body, "error.code")], `${method} ${path}: ${res.text}`).toEqual([501, "not_built"]);
      expect(String(g(res.body, "error.message")), path).toContain(named);
    }
    expect((await bench.call("marc", "GET", "/v1/bill-intake")).status, "control: intake_setting is in 0003").toBe(200);
  });

  it("SVC-BI-07 a bills mail that needs a column 0004 adds is left for the next run by the real mailbox job: no bill, no log line", async () => {
    await bench.rows(`INSERT INTO intake_address (id, organisation_id, entity_id, purpose, address, connection_id, route, state, created_by)
      SELECT $1, $2, $3, 'bills', $4, 'con_auroremail', 'alias', 'receiving', $5 WHERE NOT EXISTS (SELECT 1 FROM intake_address WHERE id = $1)`,
      [AURORE_ADDRESS.id, AURORE_ADDRESS.organisationId, AURORE_ADDRESS.entityId, AURORE_ADDRESS.address, AURORE_ADDRESS.createdBy]);
    const before = (await bench.rows(`SELECT count(*)::int AS n FROM bill`))[0]?.n;
    await expect(deliver(bench, mail([pdf("DT-2026-190.pdf", fixtureBytes("one"))]))).rejects.toThrow("logged nothing");
    expect((await bench.rows(`SELECT count(*)::int AS n FROM bill`))[0]?.n).toBe(before);
  });

  it("SVC-BI-11 with no TRAMP_SECRET_KEY a supplier login answers 501 and nothing is stored", async () => {
    const res = await bench.call("marc", "PUT", "/v1/bill-intake/logins/sup_delvaux01", { url: "https://portal.delvaux-transport.example/login", username: "aurore-compta", secret: "never-stored-1" });
    expect([res.status, g(res.body, "error.code")]).toEqual([501, "not_built"]);
    expect((await bench.rows(`SELECT count(*)::int AS n FROM supplier_login`))[0]?.n).toBe(0);
  });
});
