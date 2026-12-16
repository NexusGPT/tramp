/**
 * BILL-79 (share link with an end date; a revoked link answers `not_found`) and section 9 "A client's name leaks into
 * a share link": the shared profile names no payer. openProfileShare is the function svc-bills-intake's
 * `GET /share/{token}` calls; it is tested here on the same rig.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openProfileShare } from "../../../src/areas/bills-portal/api.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import { count, dbTitle, DELVAUX, DELVAUX_EMAIL, eventsOf, lit, needsDatabase, openPortalDb, portalSignIn, refusal, RIG_TIMEOUT_MS, sha256, startPortalRig, TEST_TIMEOUT_MS, withEventRefused } from "./harness.js";
import type { Rig } from "./harness.js";

const tokenOf = (link: string): string => link.split("/share/")[1]?.split(/[?#]/)[0] ?? "";

describe.skipIf(!needsDatabase())(dbTitle("supplier portal share links"), () => {
  let rig: Rig;
  let db: CoreDatabase;
  let token: string;
  beforeAll(async () => {
    rig = await startPortalRig("bpshares");
    db = openPortalDb(rig);
    token = (await portalSignIn(rig, DELVAUX_EMAIL)).token;
  }, RIG_TIMEOUT_MS);
  afterAll(async () => {
    await db?.close();
    await rig?.close();
  }, RIG_TIMEOUT_MS);

  it("SVC-BILLS-PORTAL-030 a share shows Delvaux's profile and no payer name; openings are counted", { timeout: TEST_TIMEOUT_MS }, async () => {
    const shared = await rig.call("POST", "/v1/portal/shares", { token, body: { what: ["details", "bank_account"], endsOn: "2026-12-31" } });
    expect(shared.status, shared.text.slice(0, 300)).toBe(200);
    const body = shared.body as { id: string; url: string; endsOn: string };
    expect(body.id).toMatch(/^psh_/);
    expect(body.endsOn).toBe("2026-12-31");
    const page = await openProfileShare(db, rig.ports.clock, tokenOf(body.url));
    const text = JSON.stringify(page);
    expect(text, "control: the page shows Delvaux").toContain("Delvaux");
    expect(text, "control: the bank account shared").toContain("BE71 0961 2345 6760");
    const payers = [...rig.sql("SELECT name FROM organisation"), ...rig.sql("SELECT name FROM entity")].map((r) => r[0]!);
    expect(payers.length).toBeGreaterThan(3);
    for (const name of payers) expect(text, `no payer name: ${name}`).not.toContain(name);
    expect(count(rig, `SELECT count(*) FROM profile_share WHERE id = ${lit(body.id)} AND jsonb_array_length(openings) = 1`), "one opening recorded").toBe(1);
    const row = rig.sql(`SELECT what::text, created_by LIKE 'ptp_%', token_sha256 FROM profile_share WHERE id = ${lit(body.id)}`)[0];
    expect(row, "the share row holds the parts, the portal person, and the link's hash").toEqual(["{bank_account,details}", "t", sha256(tokenOf(body.url))]);
    // the token is base64url (letters, digits, - and _), so it sits safely inside SQL quotes
    expect(count(rig, `SELECT count(*) FROM profile_share WHERE token_sha256 = '${tokenOf(body.url)}'`), "the link itself is never stored").toBe(0);
    expect(count(rig, `SELECT count(*) FROM verification WHERE identifier LIKE 'profile-share:%'`), "no share left in the sign-in library's table").toBe(0);
    const events = eventsOf(rig, body.id);
    expect(events.map((e) => e.slice(0, 3)), "one event row whose subject is the share").toEqual([["shareProfile", "profile_share", body.id]]);
    expect(count(rig, `SELECT count(*) FROM event_log e WHERE e::text LIKE '%${tokenOf(body.url)}%'`), "the link is in no event row").toBe(0);
    expect(page.tax, "a share without tax shows no tax").toBeUndefined();
  });

  it("SVC-BILLS-PORTAL-033 each share shows only its parts", { timeout: TEST_TIMEOUT_MS }, async () => {
    const open = async (what: string[]) => {
      const shared = await rig.call("POST", "/v1/portal/shares", { token, body: { what, endsOn: "2026-12-31" } });
      expect(shared.status, shared.text.slice(0, 200)).toBe(200);
      return openProfileShare(db, rig.ports.clock, tokenOf((shared.body as { url: string }).url));
    };
    const details = await open(["details"]);
    expect([details.details?.name, details.bankAccounts, details.tax], "details only").toEqual([expect.stringContaining("Delvaux"), undefined, undefined]);
    const bank = await open(["bank_account"]);
    expect([bank.details, bank.bankAccounts, bank.tax], "bank account only").toEqual([undefined, ["BE71 0961 2345 6760"], undefined]);
    const tax = await open(["tax"]);
    expect([tax.details, tax.bankAccounts, typeof tax.tax], "tax only").toEqual([undefined, undefined, "object"]);
  });

  it("SVC-BILLS-PORTAL-032 a tax share shows the enterprise and VAT numbers, never a national number", { timeout: TEST_TIMEOUT_MS }, async () => {
    // invented numbers: the enterprise number 0000.000.097 is no company's, the national number has no real date
    rig.sql(`UPDATE supplier SET enterprise_number = '0000.000.097', vat_number = 'BE0000000097', national_number = '99.99.99-999.99' WHERE id = ${lit(DELVAUX)}`);
    const shared = (await rig.call("POST", "/v1/portal/shares", { token, body: { what: ["tax"], endsOn: "2026-12-31" } })).body as { url: string };
    const text = JSON.stringify(await openProfileShare(db, rig.ports.clock, tokenOf(shared.url)));
    expect(text, "the enterprise number is shared").toContain("0000.000.097");
    expect(text, "the VAT number is shared").toContain("BE0000000097");
    expect(text, "no national number on a share page").not.toContain("99.99.99-999.99");
    expect(text, "the tax part alone shows no bank account").not.toContain("BE71 0961 2345 6760");
  });

  it("BILL-79 a revoked link answers not_found; an ended or unknown link too", { timeout: TEST_TIMEOUT_MS }, async () => {
    const shared = (await rig.call("POST", "/v1/portal/shares", { token, body: { what: ["details"], endsOn: "2026-12-31" } })).body as { id: string; url: string };
    expect((await openProfileShare(db, rig.ports.clock, tokenOf(shared.url))).supplier.name, "control: opens before the revoke").toContain("Delvaux");
    const revoked = await rig.call("DELETE", `/v1/portal/shares/${shared.id}`, { token });
    expect(revoked.status, revoked.text.slice(0, 300)).toBe(200);
    // the two rows can carry the same instant, so they are compared in a fixed order of their action
    expect(eventsOf(rig, shared.id).map((e) => e.slice(0, 3)).sort(), "the revoke filed its row on the share").toEqual([
      ["revokeShare", "profile_share", shared.id],
      ["shareProfile", "profile_share", shared.id],
    ]);
    await expect(openProfileShare(db, rig.ports.clock, tokenOf(shared.url)), "a revoked link").rejects.toMatchObject({ code: "not_found" });
    await expect(openProfileShare(db, rig.ports.clock, "x".repeat(43)), "an unknown link").rejects.toMatchObject({ code: "not_found" });
    const past = await rig.call("POST", "/v1/portal/shares", { token, body: { what: ["details"], endsOn: "2026-11-16" } });
    expect(refusal(past), "an end date before today").toBe("400 invalid");
    const none = await rig.call("POST", "/v1/portal/shares", { token, body: { what: [], endsOn: "2026-12-31" } });
    expect(refusal(none), "nothing to share").toBe("400 invalid");
  });

  it("SVC-BILLS-PORTAL-035 a share and a revoke each land with their event row or not at all", { timeout: TEST_TIMEOUT_MS }, async () => {
    const before = count(rig, "SELECT count(*) FROM profile_share");
    const failed = await withEventRefused(rig, "shareProfile", () => rig.call("POST", "/v1/portal/shares", { token, body: { what: ["details"], endsOn: "2026-12-31" } }));
    expect(failed.status, "the share fails when its event row cannot be written").toBe(500);
    expect(count(rig, "SELECT count(*) FROM profile_share"), "no share stays without its event row").toBe(before);
    const shared = (await rig.call("POST", "/v1/portal/shares", { token, body: { what: ["details"], endsOn: "2026-12-31" } })).body as { id: string; url: string };
    const revoke = await withEventRefused(rig, "revokeShare", () => rig.call("DELETE", `/v1/portal/shares/${shared.id}`, { token }));
    expect(revoke.status, "the revoke fails when its event row cannot be written").toBe(500);
    expect(count(rig, `SELECT count(*) FROM profile_share WHERE id = ${lit(shared.id)} AND revoked_at IS NULL`), "the share is not revoked without its event row").toBe(1);
    expect((await openProfileShare(db, rig.ports.clock, tokenOf(shared.url))).supplier.name, "control: the link still opens").toContain("Delvaux");
  });

  it("SVC-BILLS-PORTAL-034 a link opens through its end date and not after it", { timeout: TEST_TIMEOUT_MS }, async () => {
    // the service's clock is the demo day 2026-11-17
    const today = (await rig.call("POST", "/v1/portal/shares", { token, body: { what: ["details"], endsOn: "2026-11-17" } })).body as { id: string; url: string };
    expect((await openProfileShare(db, rig.ports.clock, tokenOf(today.url))).endsOn, "control: a link ending today opens today").toBe("2026-11-17");
    rig.sql(`UPDATE profile_share SET ends_on = '2026-11-16' WHERE id = ${lit(today.id)}`);
    await expect(openProfileShare(db, rig.ports.clock, tokenOf(today.url)), "the day after its end date").rejects.toMatchObject({ code: "not_found" });
  });

  it("SVC-BILLS-PORTAL-031 another supplier's share cannot be revoked from this session", { timeout: TEST_TIMEOUT_MS }, async () => {
    const lambert = (await portalSignIn(rig, "facturatie@transports-lambert.example")).token;
    const unnamed = await rig.call("POST", "/v1/portal/shares", { token: lambert, body: { what: ["details"], endsOn: "2026-12-31" } });
    expect(refusal(unnamed), "a session with two suppliers must name which one it shares").toBe("400 invalid");
    const theirs = (await rig.call("POST", "/v1/portal/shares", { token: lambert, body: { supplierId: "sup_teamcarr1", what: ["details"], endsOn: "2026-12-31" } })).body as { id: string; url: string };
    expect(refusal(await rig.call("DELETE", `/v1/portal/shares/${theirs.id}`, { token })), "Delvaux revoking Lambert's share").toBe("404 not_found");
    expect((await openProfileShare(db, rig.ports.clock, tokenOf(theirs.url))).supplier.name, "their link still opens").toContain("Lambert");
  });
});
