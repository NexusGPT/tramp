/**
 * BILL-77: "The supplier creates or imports an invoice and sends it | Makes a draft labelled 'From the supplier
 * portal'". The draft is a version 1 bill at stage to_check; its IBAN is one the payer already pays (never typed in
 * the portal: a new account goes through a supplier_change, BILL-74).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AURORE, count, dbTitle, DELVAUX, DELVAUX_EMAIL, eventsOf, fixtureFile, itemsOf, lit, needsDatabase, portalSignIn, refusal, RIG_TIMEOUT_MS, startPortalRig, TEST_TIMEOUT_MS, withEventRefused } from "./harness.js";
import type { Rig } from "./harness.js";

const fields = { number: "DT-2026-131", total: { cents: 48400, currency: "EUR" }, issuedOn: "2026-11-16", dueOn: "2026-12-16" };

describe.skipIf(!needsDatabase())(dbTitle("supplier portal invoices"), () => {
  let rig: Rig;
  let token: string;
  beforeAll(async () => {
    rig = await startPortalRig("bpinvoice");
    token = (await portalSignIn(rig, DELVAUX_EMAIL)).token;
  }, RIG_TIMEOUT_MS);
  afterAll(async () => {
    await rig?.close();
  }, RIG_TIMEOUT_MS);

  it("BILL-77 a sent invoice is a draft in the payer's bills, labelled from the supplier portal, on a known IBAN", { timeout: TEST_TIMEOUT_MS }, async () => {
    const sent = await rig.call("POST", "/v1/portal/invoices", { token, body: { supplierId: DELVAUX, entityId: AURORE, fields, file: fixtureFile("bp-invoice-131", "application/pdf") } });
    expect(sent.status, sent.text.slice(0, 300)).toBe(200);
    const body = sent.body as { id: string; status: string; label: string };
    expect(body.id).toMatch(/^bill_/);
    expect(body.status).toBe("Submitted");
    expect(body.label).toBe("From the supplier portal");
    const row = rig.sql(`SELECT entity_id, supplier_id, number, total_cents::text, stage, iban, created_by IS NULL, source, origin FROM bill WHERE id = ${lit(body.id)}`)[0];
    expect(row, "a draft whose source and origin say portal").toEqual([AURORE, DELVAUX, "DT-2026-131", "48400", "to_check", "BE71 0961 2345 6760", "t", "portal", "portal"]);
    expect(count(rig, `SELECT count(*) FROM event_log WHERE record_id = ${lit(body.id)} AND detail->>'source' = 'supplier_portal'`), "the label is on file").toBe(1);
    expect(eventsOf(rig, body.id).map((e) => e.slice(0, 5)), "one event row: the bill, its entity, no person").toEqual([["sendPortalInvoice", "bill", body.id, AURORE, "true"]]);
    const listed = itemsOf(await rig.call("GET", `/v1/portal/bills?supplierId=${DELVAUX}`, { token }));
    expect(listed.find((b) => b.id === body.id)?.status, "the supplier sees it as Submitted").toBe("Submitted");
  });

  it("SVC-BILLS-PORTAL-041 an invoice and its event row are one transaction: no event row, no bill", { timeout: TEST_TIMEOUT_MS }, async () => {
    const before = count(rig, "SELECT count(*) FROM bill");
    const failed = await withEventRefused(rig, "sendPortalInvoice", () =>
      rig.call("POST", "/v1/portal/invoices", { token, body: { supplierId: DELVAUX, entityId: AURORE, fields: { ...fields, number: "DT-2026-132" }, file: fixtureFile("bp-invoice-132", "application/pdf") } }),
    );
    expect(failed.status, "the invoice fails when its event row cannot be written").toBe(500);
    expect(count(rig, "SELECT count(*) FROM bill"), "no bill stays without its event row").toBe(before);
  });

  it("SVC-BILLS-PORTAL-040 an IBAN typed in the portal, a missing field or an unknown payer entity is refused", { timeout: TEST_TIMEOUT_MS }, async () => {
    const before = count(rig, "SELECT count(*) FROM bill");
    const withIban = await rig.call("POST", "/v1/portal/invoices", { token, body: { supplierId: DELVAUX, entityId: AURORE, fields: { ...fields, iban: "BE68 5390 0754 7034" }, file: fixtureFile("bp-040a", "application/pdf") } });
    expect(refusal(withIban), "an IBAN in the invoice fields").toBe("400 invalid");
    const noTotal = await rig.call("POST", "/v1/portal/invoices", { token, body: { supplierId: DELVAUX, entityId: AURORE, fields: { ...fields, total: undefined }, file: fixtureFile("bp-040b", "application/pdf") } });
    expect(refusal(noTotal), "no total").toBe("400 invalid");
    const elsewhere = await rig.call("POST", "/v1/portal/invoices", { token, body: { supplierId: DELVAUX, entityId: "ent_team00001", fields, file: fixtureFile("bp-040c", "application/pdf") } });
    expect(refusal(elsewhere), "an entity of another organisation").toBe("400 invalid");
    expect(count(rig, "SELECT count(*) FROM bill"), "no bill stored").toBe(before);
  });
});
