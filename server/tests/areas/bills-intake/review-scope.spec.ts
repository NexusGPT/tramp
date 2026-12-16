/**
 * The independent read's other gaps, each against a check that can fail: (e) another organisation's upload, intake rule
 * and intake line answer not_found and stay unchanged; (2) the Bill screen shows only its own bill's alerts; (3) a
 * saved portal password is sealed (no plain or base64 bytes anywhere, opens only with the key); (4) the mail handler's
 * organisation filters, the same-supplier-and-number duplicate, and no mail leaves; (6) excludedSupplierIds: 501, nothing written.
 */
import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { openSupplierSecret } from "../../../src/areas/bills-intake/usecases/save-supplier-login.js";
import { dbDescribe, g, startBench } from "./bench.js";
import type { Bench } from "./bench.js";
import { facturXPdf, DT_121, ublXml } from "./einvoice-files.js";
import { deliver, mail, pdf, setUp } from "./mail-kit.js";

const KEY = randomBytes(32).toString("hex");
const SECRET = `Rev-Scope-${randomBytes(6).toString("hex")}`;
const TEAM = "org_team00001";

dbDescribe("review gaps: scope, alerts, sealed logins, mail filters, unbuilt columns", () => {
  let bench: Bench;
  const one = async (text: string, v: unknown[] = []) => (await bench.rows(text, v))[0];
  beforeAll(async () => {
    bench = await startBench("bills_review_scope", { withStores: true, reads: {}, env: { TRAMP_SECRET_KEY: KEY } });
    await setUp(bench);
    // Real stored bytes with their right hash: a missing org guard would let Marc's request take this upload.
    const teamFile = Buffer.from("bills-fixture:team-upload");
    await bench.ports.files.put({ key: "uploads/team/x.pdf", bytes: new Uint8Array(teamFile), contentType: "application/pdf" });
    await bench.rows(`INSERT INTO upload (id, organisation_id, file_key, size_bytes, content_type, sha256, state, expires_at) VALUES ('upl_revteam0001', $1, 'uploads/team/x.pdf', $2, 'application/pdf', $3, 'received', now() + interval '1 hour')`, [TEAM, teamFile.length, createHash("sha256").update(teamFile).digest("hex")]);
    await bench.rows(`INSERT INTO intake_rule (id, organisation_id, kind, scope, condition, action, position) VALUES ('inr_revteam0001', $1, 'intake', 'general', 'subject has reminder', 'skip', 0)`, [TEAM]);
    await bench.rows(`INSERT INTO intake_address (id, organisation_id, entity_id, purpose, address, connection_id, route, state, created_by) VALUES ('ina_revteam0001', $1, NULL, 'bills', 'team@verhaegen-example.test', 'con_teambank1', 'alias', 'receiving', 'per_teamlead1')`, [TEAM]);
    await bench.rows(`INSERT INTO intake_mail (id, organisation_id, connection_id, intake_address_id, entity_id, purpose, address, message_id, received_at, sender, subject, outcome, bill_ids, made_ids) VALUES ('iml_revteam0001', $1, 'con_teambank1', 'ina_revteam0001', NULL, 'bills', 'team@verhaegen-example.test', '<t@x>', now(), 'forwarding-noreply@google.example', 'Confirm', 'forwarding_confirmation', '{}', '{}')`, [TEAM]);
  }, 300_000);
  afterAll(async () => bench?.close());

  it("REV-E1a another organisation's upload is not_found to a file field and stays received", async () => {
    expect((await bench.call("marc", "POST", "/v1/bills/bill_dt2026118/documents", { file: { uploadId: "upl_revteam0001" }, role: "supporting" })).status).toBe(404);
    expect((await one(`SELECT state FROM upload WHERE id = 'upl_revteam0001'`))?.state).toBe("received");
  });

  it("REV-E1b another organisation's intake rule is not_found and is not deleted", async () => {
    expect((await bench.call("marc", "DELETE", "/v1/bill-intake/rules?ruleId=inr_revteam0001")).status).toBe(404);
    expect(await one(`SELECT id FROM intake_rule WHERE id = 'inr_revteam0001'`)).toEqual({ id: "inr_revteam0001" });
  });

  it("REV-E1c another organisation's intake line is not_found to confirmForwarding", async () => {
    expect((await bench.call("marc", "POST", "/v1/bill-intake/forwarding/confirm", { intakeMailId: "iml_revteam0001" })).status).toBe(404);
  });

  it("REV-E2 the Bill screen shows only its own bill's alerts", async () => {
    await bench.rows(`INSERT INTO bill_alert (id, organisation_id, bill_id, kind, severity, detail) VALUES ('bla_revother001', 'org_demogroup', 'bill_eb5521000', 'unusual_amount', 'yellow', 'other bill')`);
    const ids = ((g((await bench.call("marc", "GET", "/v1/bills/bill_dt2026118")).body, "alerts") ?? []) as Array<{ id: string }>).map((a) => a.id);
    const own = (await bench.rows(`SELECT id FROM bill_alert WHERE bill_id = 'bill_dt2026118' ORDER BY id`)).map((r) => r.id);
    expect([...ids].sort()).toEqual(own);
    expect(own.length).toBeGreaterThan(0);
  });

  it("REV-L1 a saved portal password: no plain or base64 bytes in the file or the row; it opens with the key only", async () => {
    expect((await bench.call("marc", "PUT", "/v1/bill-intake/logins/sup_delvaux01", { url: "https://portal.delvaux-transport.example/login", username: "aurore-compta", secret: SECRET })).status).toBe(200);
    const row = await one(`SELECT secret_ref, row_to_json(supplier_login)::text AS whole FROM supplier_login WHERE supplier_id = 'sup_delvaux01'`);
    const stored = Buffer.from(await bench.ports.files.get(String(row?.secret_ref)));
    const b64 = Buffer.from(SECRET).toString("base64");
    expect([stored.includes(SECRET), stored.toString("latin1").includes(b64), String(row?.whole).includes(SECRET), String(row?.whole).includes(b64)]).toEqual([false, false, false, false]);
    expect(openSupplierSecret(KEY, "org_demogroup", stored)).toBe(SECRET);
    expect(() => openSupplierSecret(randomBytes(32).toString("hex"), "org_demogroup", stored), "another key").toThrow();
  });

  it("REV-M1 a file stored in another organisation is no duplicate here; another organisation's supplier domain is no known sender here", async () => {
    const bytes = facturXPdf({ ...DT_121, number: "DT-2026-301" });
    await bench.rows(`INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, created_at, sha256) VALUES ('doc_revteam0001', 'ent_team00001', 'ent_team00001/x/a.pdf', 'a.pdf', 'application/pdf', 'upload', now(), $1)`, [createHash("sha256").update(bytes).digest("hex")]);
    expect((await deliver(bench, mail([pdf("DT-2026-301.pdf", bytes)]))).outcome, "same file, other organisation").toBe("drafts");
    await bench.rows(`INSERT INTO supplier (id, organisation_id, name, email, email_domains, known_ibans) VALUES ('sup_revteam0001', $1, 'Team Only BV', NULL, '{team-only.example}', '{}')`, [TEAM]);
    expect((await deliver(bench, mail([pdf("TO-1.pdf", facturXPdf({ ...DT_121, number: "TO-1" }))], { from: "billing@team-only.example" }))).outcome).toBe("filtered");
  });

  it("REV-M2 a mail bill with the same supplier and number as a bill in tramp is a duplicate, never a second bill; no mail leaves", async () => {
    const count = async () => Number((await one(`SELECT count(*)::int AS n FROM bill WHERE supplier_id = 'sup_delvaux01' AND number = 'DT-2026-302'`))?.n);
    expect((await deliver(bench, mail([pdf("DT-2026-302.pdf", facturXPdf({ ...DT_121, number: "DT-2026-302" }))]))).outcome).toBe("drafts");
    const again = await deliver(bench, mail([{ fileName: "DT-2026-302.xml", contentType: "application/xml", bytes: new Uint8Array(Buffer.from(ublXml({ ...DT_121, number: "DT-2026-302" }))) }]));
    expect([again.outcome, await count()]).toEqual(["duplicate", 1]);
    expect(again.reason ?? "").toContain("same supplier and number");
    expect([(await bench.ports.mail.sent()).length, (await bench.ports.sender.sent()).length], "nothing sent without a tap").toEqual([0, 0]);
  });

  it("REV-S1 excludedSupplierIds answers 501 naming its column and writes nothing of the request", async () => {
    const res = await bench.call("marc", "PUT", "/v1/bill-intake", { maskFiltered: true, excludedSupplierIds: ["sup_delvaux01"] });
    expect([res.status, String(g(res.body, "error.message"))]).toEqual([501, expect.stringContaining("excluded_supplier_ids")]);
    expect(g((await bench.call("marc", "GET", "/v1/bill-intake")).body, "settings.maskFiltered")).toBe(false);
  });
});
