/**
 * Lane svc-bills-intake: the requests of v2-bills-intake on the real service, each against a check that can fail:
 * the sign-in wall of every session route (V2-SV-03), and the section-9 high-risk rows this part answers (a secret
 * never returned, an upload whose bytes differ never taken, one's own bill never approved in bulk, another
 * organisation's bill never linked). Expected values come from the spec and the demo seed.
 */
import { createHash, randomBytes } from "node:crypto";
import { V2 } from "@tramp/contracts";
import { afterAll, beforeAll, expect, it } from "vitest";

import { g, dbDescribe, startBench } from "./bench.js";
import type { Bench } from "./bench.js";

const SECRET = `Svc-Bi-${randomBytes(6).toString("hex")}`;
const url = (path: string) => path.replace(/\{([A-Za-z0-9_]+)\}/g, "x_demo0001");

dbDescribe("v2-bills-intake requests", () => {
  let bench: Bench;
  beforeAll(async () => {
    bench = await startBench("bills_routes", { withStores: true, reads: {}, env: { TRAMP_SECRET_KEY: randomBytes(32).toString("hex") } });
  }, 300_000);
  afterAll(async () => bench?.close());

  it("SVC-BI-01 every session route of the file answers 401 without a session; openShare is no session route", async () => {
    const wrong: string[] = [];
    for (const r of V2.v2RoutesOfFile("v2-bills-intake")) {
      const res = await bench.call("nobody", r.method, url(r.path), r.method === "GET" || r.method === "DELETE" ? undefined : {});
      if ((r.auth === "session") !== (res.status === 401)) wrong.push(`${r.method} ${r.path} → ${res.status}`);
    }
    expect(V2.v2RoutesOfFile("v2-bills-intake")).toHaveLength(41);
    expect(wrong).toEqual([]);
  });

  it("SVC-BI-02 a saved supplier-portal password is never answered, logged or stored in the database (HR-BILL-09)", async () => {
    const saved = await bench.call("marc", "PUT", "/v1/bill-intake/logins/sup_delvaux01", { url: "https://portal.delvaux-transport.example/login", username: "aurore-compta", secret: SECRET });
    expect(saved.status, saved.text).toBe(200);
    const intake = await bench.call("marc", "GET", "/v1/bill-intake");
    expect(intake.text).toContain("aurore-compta");
    const leaks = await bench.rows(`SELECT (SELECT count(*) FROM event_log WHERE detail::text LIKE $1)::int AS log, (SELECT count(*) FROM supplier_login WHERE row_to_json(supplier_login)::text LIKE $1)::int AS store`, [`%${SECRET}%`]);
    expect([saved.text.includes(SECRET), intake.text.includes(SECRET), intake.text.includes("secret"), leaks[0]]).toEqual([false, false, false, { log: 0, store: 0 }]);
  });

  it("SVC-BI-03 an upload whose stored bytes differ from its sha256 is refused, and no bill takes it (HR-BILL-14)", async () => {
    const declared = Buffer.alloc(11 * 1024 * 1024, 0x41);
    const make = async (id: string, stored: Buffer) => {
      await bench.ports.files.put({ key: `uploads/org_demogroup/${id}/scan.pdf`, bytes: new Uint8Array(stored), contentType: "application/pdf" });
      await bench.rows(`INSERT INTO upload (id, organisation_id, file_key, size_bytes, content_type, sha256, state, expires_at) VALUES ($1, 'org_demogroup', $2, $3, 'application/pdf', $4, 'waiting', now() + interval '15 minutes')`, [id, `uploads/org_demogroup/${id}/scan.pdf`, declared.length, createHash("sha256").update(declared).digest("hex")]);
    };
    await make("upl_svcbiswapped1", Buffer.alloc(declared.length, 0x42));
    const bad = await bench.call("camille", "POST", "/v1/uploads/upl_svcbiswapped1/done");
    expect([bad.status, g(bad.body, "error.code")]).toEqual([400, "invalid"]);
    const take = await bench.call("camille", "POST", "/v1/bills/bill_dt2026118/documents", { file: { uploadId: "upl_svcbiswapped1" }, role: "supporting" });
    expect([take.status, g(take.body, "error.code")]).toEqual([400, "invalid"]);
    await make("upl_svcbimatched1", declared);
    expect((await bench.call("camille", "POST", "/v1/uploads/upl_svcbimatched1/done")).status, "control: matching bytes").toBe(200);
    const good = await bench.call("camille", "POST", "/v1/bills/bill_dt2026118/documents", { file: { uploadId: "upl_svcbimatched1" }, role: "supporting" });
    expect(good.status, good.text).toBe(201);
    const small = await bench.call("camille", "POST", "/v1/uploads", { fileName: "a.pdf", contentType: "application/pdf", sizeBytes: 1000, sha256: "a".repeat(64) });
    expect([small.status, g(small.body, "error.code")], "a small file travels in the body").toEqual([400, "invalid"]);
  });

  it("SVC-BI-04 bulk approval of one's own bill is refused with 'you added it'; the other bill is approved", async () => {
    await bench.rows(`UPDATE bill SET created_by = 'per_camille1' WHERE id = 'bill_bl8802000'`);
    await bench.rows(`UPDATE bill SET stage = 'to_approve' WHERE id = 'bill_bl8802000'`);
    await bench.rows(`DELETE FROM approval WHERE bill_id = 'bill_bl8802000'`);
    const before = (await bench.rows(`SELECT count(*)::int AS n FROM approval WHERE bill_id = 'bill_dt2026118'`))[0]?.n;
    const res = await bench.call("camille", "POST", "/v1/bills/approve", { billIds: ["bill_bl8802000", "bill_dt2026118"], warningsShown: { bill_dt2026118: ["new_bank_account"] } });
    expect(res.status, res.text).toBe(200);
    expect(res.text).toContain("you added it");
    expect((await bench.rows(`SELECT count(*)::int AS n FROM approval WHERE bill_id = 'bill_bl8802000'`))[0]?.n).toBe(0);
    expect((await bench.rows(`SELECT count(*)::int AS n FROM approval WHERE bill_id = 'bill_dt2026118'`))[0]?.n, `control: ${res.text.slice(0, 300)}`).toBe(Number(before) + 1);
  });

  it("SVC-BI-08 version 1 reads a draft with empty fields; submit refuses it, naming each missing field, until corrected", async () => {
    await bench.rows(`INSERT INTO bill (id, entity_id, supplier_id, file_key, source, stage, created_at) VALUES ('bill_svcbidraft1', 'ent_aurore01', 'sup_delvaux01', 'ent_aurore01/bill_svcbidraft1/scan.pdf', 'mailbox', 'to_check', now())`);
    const detail = await bench.call("marc", "GET", "/v1/bills/bill_svcbidraft1");
    expect([detail.status, g(detail.body, "amount"), g(detail.body, "approval"), g(detail.body, "stage")], detail.text.slice(0, 300)).toEqual([200, null, null, "to_check"]);
    const list = await bench.call("marc", "GET", "/v1/bills?entityId=ent_aurore01");
    expect(list.status, list.text.slice(0, 300)).toBe(200);
    expect(((g(list.body, "items") ?? []) as Array<{ billId: string; amount: unknown }>).find((r) => r.billId === "bill_svcbidraft1")?.amount).toBeNull();
    const early = await bench.call("marc", "POST", "/v1/bills/bill_svcbidraft1/submit");
    expect([early.status, g(early.body, "error.code")]).toEqual([400, "invalid"]);
    expect(((g(early.body, "error.fields") ?? []) as Array<{ path: string }>).map((f) => f.path)).toEqual(["/bill/number", "/bill/total", "/bill/dueOn", "/bill/iban"]);
    const fixed = await bench.call("marc", "PATCH", "/v1/bills/bill_svcbidraft1", { number: "DT-2026-199", total: { cents: 12000, currency: "EUR" }, dueOn: "2026-12-20", iban: "BE68 5390 0754 7034" });
    expect(fixed.status, fixed.text.slice(0, 300)).toBe(200);
    const sent = await bench.call("marc", "POST", "/v1/bills/bill_svcbidraft1/submit");
    expect([sent.status, g(sent.body, "stage")], sent.text.slice(0, 300)).toEqual([200, "to_approve"]);
  });

  it("SVC-BI-09 bill rules: defaults, a saved change, and the four fields that always restart approvals stay", async () => {
    const first = await bench.call("marc", "GET", "/v1/bill-rules");
    expect([first.status, g(first.body, "restartList"), g(first.body, "autoSubmit")], first.text.slice(0, 300)).toEqual([200, ["supplier", "total", "iban", "paymentDate"], "off"]);
    const put = await bench.call("marc", "PUT", "/v1/bill-rules", { reviewPolicyText: "Check the order number above 1,000 euros.", restartList: ["supplier", "total", "iban", "paymentDate", "dueOn"], syncMoment: "at_creation", autoSubmit: "after_1" });
    expect(put.status, put.text.slice(0, 300)).toBe(200);
    const again = await bench.call("marc", "GET", "/v1/bill-rules");
    expect([g(again.body, "reviewPolicyText"), g(again.body, "restartList"), g(again.body, "syncMoment"), g(again.body, "autoSubmit")]).toEqual(["Check the order number above 1,000 euros.", ["supplier", "total", "iban", "paymentDate", "dueOn"], "at_creation", "after_1"]);
    const drop = await bench.call("marc", "PUT", "/v1/bill-rules", { restartList: ["supplier", "total", "dueOn"] });
    expect([drop.status, g(drop.body, "error.code")]).toEqual([400, "invalid"]);
    expect((await bench.call("camille", "PUT", "/v1/bill-rules", { syncMoment: "after_approval" })).status, "a member may not change the rules").toBe(403);
  });

  it("SVC-BI-10 the Bill screen shows DT-2026-118's red new-account alert, and a red alert needs a reason to go (HR-BILL-13)", async () => {
    const bill = await bench.call("marc", "GET", "/v1/bills/bill_dt2026118");
    const alerts = (g(bill.body, "alerts") ?? []) as Array<{ id: string; kind: string; severity: string }>;
    expect(alerts.map((a) => [a.kind, a.severity]), bill.text.slice(0, 300)).toContainEqual(["new_bank_account", "red"]);
    const red = alerts.find((a) => a.severity === "red")!;
    expect((await bench.call("marc", "POST", `/v1/bills/bill_dt2026118/alerts/${red.id}/dismiss`, { reason: " " })).status).toBe(400);
  });

  it("SVC-BI-05 hold and release a bill; a link to another organisation's bill is not_found", async () => {
    const held = await bench.call("marc", "POST", "/v1/bills/bill_eb5521000/hold", { reason: "waiting for the credit note" });
    expect([held.status, g(held.body, "held")]).toEqual([200, true]);
    const released = await bench.call("marc", "DELETE", "/v1/bills/bill_eb5521000/hold");
    expect([released.status, g(released.body, "held")]).toEqual([200, false]);
    const other = await bench.call("marc", "PUT", "/v1/bills/bill_eb5521000/links/bill_team00001", { label: "credit for", reverseLabel: "credited by" });
    expect([other.status, g(other.body, "error.code")]).toEqual([404, "not_found"]);
    const ok = await bench.call("marc", "PUT", "/v1/bills/bill_eb5521000/links/bill_bl8802000", { label: "credit for", reverseLabel: "credited by" });
    expect(ok.status, ok.text).toBe(200);
  });
});
