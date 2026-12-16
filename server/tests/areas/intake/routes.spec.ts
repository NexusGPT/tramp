/**
 * Lane svc-intake, Done-when 2: every request of V2.v2RoutesOfFile("v2-intake") answers on the served service with
 * the area's shape, and none answers 501 while its stores exist. Then the area's rules (extension.md section 9):
 * H1, H2, H3, H7, H11, H12, the W1 conflict, and the lead's rule for a store with no table (501 naming it).
 */
import { V2 } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postgresAvailable } from "../../fixtures/contract/local-postgres.js";
import { eur, fixtureBytes, g, startBench, values } from "./harness.js";
import type { Bench } from "./harness.js";

const AURORE = "ent_aurore01";
const RECEIPTS = "aurore+recus@centres-example.test";
const reads = { "elec-1187": values({ supplier: "Elec Benelux Energie NV", invoiceNumber: "EB-2026-1187", total: eur(84210), date: "2026-11-14", dueOn: "2026-12-01", iban: "BE62 5100 0754 7060" }) };
const url = (path: string) => path.replace("{clientId}", "cli_unknown0001").replace("{intakeAddressId}", "ina_unknown0001").replace("{connectionId}", "con_auroremail").replace("{movementId}", "mv_gn20261017");

let b: Bench;
describe.skipIf(!postgresAvailable())("svc-intake requests and rules on the demo seed", () => {
  beforeAll(async () => {
    b = await startBench("intake_routes", { reads });
  }, 240_000);
  afterAll(async () => b?.close());

  it("SVC-INTAKE-001 every request of v2-intake is served and none answers 501 not_built (finance lead, empty bodies)", async () => {
    const routes = V2.v2RoutesOfFile("v2-intake");
    expect(routes).toHaveLength(14);
    const notBuilt: string[] = [];
    for (const r of routes) {
      const res = await b.call("marc", r.method, url(r.path), r.method === "GET" ? undefined : {});
      if (res.status === 501) notBuilt.push(`${r.method} ${r.path}: ${res.text}`);
    }
    expect(notBuilt).toEqual([]);
  });

  it("SVC-INTAKE-002 the answers carry the area's shape: an address, a list, a reading, the extension context, the mail status", async () => {
    const add = await b.call("marc", "POST", "/v1/intake-addresses", { entityId: AURORE, purpose: "receipts", address: RECEIPTS, connectionId: "con_auroremail", route: "plus_address", routeValue: null });
    expect(add.status, add.text).toBe(201);
    expect(Object.keys(add.body as object).sort()).toEqual(["address", "connectionId", "createdBy", "entityId", "entityName", "firstSeenAt", "id", "lastSeenAt", "purpose", "route", "routeValue", "state"]);
    expect(g(await (await b.call("camille", "GET", "/v1/intake-addresses")).body, "items.0.address")).toBe(RECEIPTS);
    const reading = await b.call("marc", "PATCH", "/v1/mail-readings/con_auroremail", { excludeInternal: true, backfillDays: 14 });
    expect([reading.status, g(reading.body, "excludeInternal"), g(reading.body, "backfillDays")], reading.text).toEqual([200, true, 14]);
    const again = await b.call("marc", "PATCH", "/v1/mail-readings/con_auroremail", { excludeInternal: null });
    expect([g(again.body, "excludeInternal"), g(again.body, "backfillDays")], "three-null: null puts back the default, a key left out keeps its value").toEqual([false, 14]);
    expect(await b.rows(`SELECT count(*)::int AS n FROM mail_reading WHERE connection_id = 'con_auroremail'`)).toEqual([{ n: 1 }]);
    expect((await b.call("marc", "PATCH", "/v1/mail-readings/con_auroremail", { backfillDays: 61 })).status).toBe(400);
    const readings = await b.call("marc", "GET", `/v1/mail-readings?entityId=${AURORE}`);
    expect([g(readings.body, "items.0.connectionId"), g(readings.body, "items.0.backfillDays")], readings.text).toEqual(["con_auroremail", 14]);
    const ctx = await b.call("camille", "GET", "/v1/extension/context?domain=www.booking.com");
    expect([ctx.status, g(ctx.body, "domain"), g(ctx.body, "travelSite"), g(ctx.body, "fetchMerchant")], ctx.text).toEqual([200, "booking.com", true, null]);
    const none = await b.call("camille", "GET", "/v1/extension/mail-status?from=a%40b.example&subject=x&date=2026-11-17");
    expect(none.body).toEqual({ kind: "none", id: null, state: null, url: null });
    expect((await b.call("camille", "GET", "/v1/movements/mv_gn20261017/calendar-hint")).body).toMatchObject({ hint: null });
  });

  it("SVC-INTAKE-003 W1 conflict: one address serves one purpose ('This address already serves Receipts for Centre Aurore.')", async () => {
    const dup = await b.call("marc", "POST", "/v1/intake-addresses", { entityId: AURORE, purpose: "bills", address: RECEIPTS.toUpperCase(), connectionId: "con_auroremail", route: "alias", routeValue: null });
    expect([dup.status, g(dup.body, "error.message")]).toEqual([409, "This address already serves Receipts for Centre Aurore."]);
    const wrongLink = await b.call("marc", "POST", "/v1/intake-addresses", { entityId: AURORE, purpose: "bills", address: "x@centres-example.test", connectionId: "con_aurorebank", route: "alias", routeValue: null });
    expect(wrongLink.status).toBe(400);
    const bookings = await b.call("marc", "POST", "/v1/intake-addresses", { entityId: AURORE, purpose: "bookings", address: "aurore+voyages@centres-example.test", connectionId: "con_auroremail", route: "plus_address", routeValue: null });
    expect([bookings.status, g(bookings.body, "purpose")], bookings.text).toEqual([201, "bookings"]);
  });

  it("SVC-INTAKE-004 H1 + scope: Camille (member of Aurore) cannot add an address for Cobalt, and a member may not manage intake", async () => {
    const cobalt = await b.call("camille", "POST", "/v1/intake-addresses", { entityId: "ent_cobalt01", purpose: "bills", address: "c@centres-example.test", connectionId: "con_auroremail", route: "alias", routeValue: null });
    expect(cobalt.status).toBe(404);
    const own = await b.call("camille", "POST", "/v1/intake-addresses", { entityId: AURORE, purpose: "bills", address: "c@centres-example.test", connectionId: "con_auroremail", route: "alias", routeValue: null });
    expect(own.status).toBe(403);
  });

  it("SVC-INTAKE-005 H2 a receipts email with From camille@ but dmarc=fail makes nothing and is logged refused_not_authenticated; an unknown sender refused_unknown_sender", async () => {
    const base = { to: [RECEIPTS], cc: [], subject: "Reçu", inReplyTo: null, labels: [], attachments: [{ fileName: "r.pdf", contentType: "application/pdf", bytes: fixtureBytes("elec-1187") }] };
    b.sink.deliver("aurore@centres-example.test", { ...base, messageId: "<forged@x>", from: "camille@centres-example.test", receivedAt: "2026-11-17T08:00:00+01:00", authenticationResults: "mx; dmarc=fail; spf=fail" });
    b.sink.deliver("aurore@centres-example.test", { ...base, messageId: "<stranger@x>", from: "someone@else.example", receivedAt: "2026-11-17T08:01:00+01:00", authenticationResults: "mx; dmarc=pass" });
    await b.runJob();
    expect(await b.rows(`SELECT message_id, outcome FROM intake_mail WHERE address = $1 ORDER BY message_id`, [RECEIPTS])).toEqual([
      { message_id: "<forged@x>", outcome: "refused_not_authenticated" },
      { message_id: "<stranger@x>", outcome: "refused_unknown_sender" },
    ]);
  });

  it("SVC-INTAKE-006 H11 the mail bar: Marc sees the bill an email made; Sofia (Lumen) gets 'none' for it, like an unknown email", async () => {
    const bills = "aurore+factures@centres-example.test";
    await b.call("marc", "POST", "/v1/intake-addresses", { entityId: AURORE, purpose: "bills", address: bills, connectionId: "con_auroremail", route: "plus_address", routeValue: null });
    b.sink.deliver("aurore@centres-example.test", { messageId: "<eb@x>", from: "Elec Benelux <factures@elec-benelux.example>", to: [bills], cc: [], subject: "Facture EB-2026-1187", receivedAt: "2026-11-17T08:41:00+01:00", inReplyTo: null, labels: [], authenticationResults: null, attachments: [{ fileName: "eb.pdf", contentType: "application/pdf", bytes: fixtureBytes("elec-1187") }] });
    await b.runJob();
    const q = "/v1/extension/mail-status?from=factures%40elec-benelux.example&subject=Facture%20EB-2026-1187&date=2026-11-17";
    expect(g((await b.call("marc", "GET", q)).body, "kind")).toBe("bill");
    expect((await b.call("sofia", "GET", q)).body).toEqual({ kind: "none", id: null, state: null, url: null });
  });

  it("SVC-INTAKE-007 H12 + defaults: a page address is refused; fetching and the site record stay off until the organisation allows them", async () => {
    expect((await b.call("camille", "GET", "/v1/extension/context?domain=https%3A%2F%2Ffigma.com%2Ffile%2FAB12")).status).toBe(400);
    expect(g((await b.call("camille", "GET", "/v1/extension/fetch-tasks")).body, "error.code")).toBe("not_allowed");
    expect(g((await b.call("camille", "POST", "/v1/extension/site-use", { days: [{ domain: "figma.com", day: "2026-11-16" }] })).body, "error.code")).toBe("not_allowed");
    await b.rows(`INSERT INTO client_install VALUES ('cli_svcintake0001', 'org_demogroup', 'per_camille1', 'extension', 'edge', '1.0.0', true, false, true, now(), now())`);
    const on = await b.call("camille", "PATCH", "/v1/clients/cli_svcintake0001", { fetchReceipts: true });
    expect([on.status, g(on.body, "error.code")]).toEqual([403, "not_allowed"]);
    expect((await b.call("sofia", "PATCH", "/v1/clients/cli_svcintake0001", { recordSites: false })).status).toBe(404);
  });

  it("SVC-INTAKE-009 switched on: Camille's own Bol.com payment is a fetch task; its report is kept; only a software-list domain is recorded, once a day, host only", async () => {
    await b.rows(`UPDATE organisation SET extension_fetch_receipts = true, extension_site_record = true WHERE id = 'org_demogroup'`);
    expect((await b.call("camille", "PATCH", "/v1/clients/cli_svcintake0001", { fetchReceipts: true })).status).toBe(200);
    await b.rows(`INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, counterparty, bank_id) VALUES ('mv_svcintake0001', 'ent_aurore01', 'BE12 3456 7890 2204', '2026-11-12', 'out', 6499, 'Bol.com', 'SVCINTAKE-0001')`);
    await b.rows(`INSERT INTO expense (id, organisation_id, entity_id, movement_id, spender_person_id, state, cleared_by_ai, changed_after_sync) VALUES ('exp_svcintake0001', 'org_demogroup', 'ent_aurore01', 'mv_svcintake0001', 'per_camille1', 'to_complete', false, false)`);
    const tasks = await b.call("camille", "GET", "/v1/extension/fetch-tasks");
    expect(g(tasks.body, "items"), tasks.text).toEqual([{ movementId: "mv_svcintake0001", merchantKey: "bol.com", date: "2026-11-12", amount: { cents: 6499, currency: "EUR" } }]);
    expect(g((await b.call("marc", "GET", "/v1/extension/fetch-tasks")).body, "error.code"), "Marc has no install with fetching on").toBe("not_allowed");
    const steps = [{ at: "2026-11-17T09:00:00+01:00", step: "tab_opened" }];
    const report = await b.call("camille", "POST", "/v1/extension/fetch-tasks/mv_svcintake0001", { outcome: "merchant_sign_in_needed", steps, startedAt: "2026-11-17T09:00:00+01:00", endedAt: "2026-11-17T09:00:30+01:00" });
    expect([report.status, g(report.body, "outcome")], report.text).toEqual([200, "merchant_sign_in_needed"]);
    expect(await b.rows(`SELECT merchant_key, outcome, steps FROM receipt_fetch WHERE movement_id = 'mv_svcintake0001'`)).toEqual([{ merchant_key: "bol.com", outcome: "merchant_sign_in_needed", steps }]);
    expect((await b.call("camille", "POST", "/v1/extension/fetch-tasks/mv_gn20261017", { outcome: "failed", steps, startedAt: "2026-11-17T09:00:00+01:00" })).status, "not her own payment").toBe(404);
    await b.rows(`INSERT INTO software_app (id, organisation_id, supplier_id, name, domain, source) VALUES ('swa_svcintake0001', 'org_demogroup', 'sup_garagenord', 'Figma', 'figma.com', 'extension')`);
    const used = await b.call("camille", "POST", "/v1/extension/site-use", { days: [{ domain: "www.figma.com", day: "2026-11-16" }, { domain: "news.example.org", day: "2026-11-16" }, { domain: "figma.com", day: "2026-11-16" }] });
    expect([used.status, g(used.body, "stored"), g(used.body, "dropped")], used.text).toEqual([200, 1, 2]);
    expect(await b.rows(`SELECT domain, to_char(day, 'YYYY-MM-DD') AS day FROM site_use WHERE person_id = 'per_camille1'`)).toEqual([{ domain: "figma.com", day: "2026-11-16" }]);
  });

  it("SVC-INTAKE-008 a store with no table answers 501 not_built naming it (the lead's rule), never an empty list", async () => {
    await b.rows(`DROP TABLE intake_address CASCADE`);
    const res = await b.call("marc", "GET", "/v1/intake-addresses");
    expect([res.status, g(res.body, "error.code")]).toEqual([501, "not_built"]);
    expect(g(res.body, "error.message")).toContain("intake_address");
    expect(await b.runJob()).toMatchObject({ skipped: expect.stringContaining("intake_address") });
  });
});
