/**
 * BILL-74: "the supplier sees its bills and payments and edits company and bank details; a bank change waits for
 * approval" — check: "A bank change from the portal makes a `supplier_change` waiting at step 1". Section 9: "Delvaux's
 * portal change to a new IBAN leaves Pay on the old IBAN. Only an approved `supplier_change` moves it."
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { taxDetailsOf } from "../../../src/areas/bills-portal/api.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import { BILL_DELVAUX, count, dbTitle, DELVAUX, DELVAUX_EMAIL, ELEC, eventsOf, lit, needsDatabase, openPortalDb, portalSignIn, refusal, RIG_TIMEOUT_MS, startPortalRig, TEST_TIMEOUT_MS, withEventRefused } from "./harness.js";
import type { Rig } from "./harness.js";

const NEW_IBAN = "BE68 5390 0754 7034"; // published example IBAN (both check digit rules hold), never a real account
const OLD_IBAN = "BE71 0961 2345 6760"; // the seed's Delvaux account, stored by the seed, never sent through a route
// Two IBANs that cannot be anyone's account, because each fails a check digit rule:
const WRONG_ISO = "BE69 5390 0754 7034"; // the example with its ISO 13616 check digits changed (mod 97 fails)
const WRONG_BELGIAN = "BE41 5390 0754 7035"; // ISO digits right, Belgian check (first 10 digits mod 97 = last 2) wrong

describe.skipIf(!needsDatabase())(dbTitle("supplier portal: company and bank details"), () => {
  let rig: Rig;
  let token: string;
  let db: CoreDatabase;
  beforeAll(async () => {
    rig = await startPortalRig("bpsupplier");
    token = (await portalSignIn(rig, DELVAUX_EMAIL)).token;
    db = openPortalDb(rig);
  }, RIG_TIMEOUT_MS);
  afterAll(async () => {
    await db?.close();
    await rig?.close();
  }, RIG_TIMEOUT_MS);

  it("BILL-74 a bank change from the portal makes a supplier_change waiting at step 1, and Pay keeps the old IBAN", { timeout: TEST_TIMEOUT_MS }, async () => {
    const ibansBefore = rig.sql(`SELECT known_ibans::text FROM supplier WHERE id = ${lit(DELVAUX)}`)[0]?.[0];
    const billIbanBefore = rig.sql(`SELECT iban FROM bill WHERE id = ${lit(BILL_DELVAUX)}`)[0]?.[0];
    const changed = await rig.call("PATCH", `/v1/portal/supplier/${DELVAUX}`, { token, body: { bankAccount: { iban: NEW_IBAN, holderName: "Delvaux Transport & Logistique BVBA" } } });
    expect(changed.status, changed.text.slice(0, 300)).toBe(200);
    const body = changed.body as { supplierChange?: { id?: string; state?: string; step?: number } };
    const changeId = body.supplierChange?.id ?? "";
    expect(changeId).toMatch(/^sch_/);
    expect(body.supplierChange?.state).toBe("pending");
    expect(body.supplierChange?.step, "waiting at step 1").toBe(1);
    const row = rig.sql(`SELECT supplier_id, kind, source, state, requested_by IS NULL FROM supplier_change WHERE id = ${lit(changeId)}`)[0];
    expect(row).toEqual([DELVAUX, "edit", "form", "pending", "t"]);
    const account = rig.sql(`SELECT id, iban, holder_name FROM supplier_bank_account WHERE supplier_id = ${lit(DELVAUX)} AND state = 'pending' AND source = 'form'`);
    expect(account.length, "the new account waits as pending").toBe(1);
    // vendors.md:309: fields is a list of {field, old, new}; a bank account names the pending account it proposes
    const fields = JSON.parse(rig.sql(`SELECT fields::text FROM supplier_change WHERE id = ${lit(changeId)}`)[0]![0]!) as unknown;
    expect(fields, "the change's fields, in vendors.md's shape").toEqual([
      { field: "bank_account", old: null, new: { accountId: account[0]![0], iban: NEW_IBAN, holderName: "Delvaux Transport & Logistique BVBA", bic: null } },
    ]);
    expect(account[0]!.slice(1), "stored in the printed form of the seed's IBANs").toEqual([NEW_IBAN, "Delvaux Transport & Logistique BVBA"]);
    expect(rig.sql(`SELECT known_ibans::text FROM supplier WHERE id = ${lit(DELVAUX)}`)[0]?.[0], "the supplier's paid accounts are untouched").toBe(ibansBefore);
    expect(rig.sql(`SELECT iban FROM bill WHERE id = ${lit(BILL_DELVAUX)}`)[0]?.[0], "the bill's IBAN is untouched").toBe(billIbanBefore);
    expect(String(ibansBefore), "control: the old IBAN is the known one").toContain(OLD_IBAN);
    expect(eventsOf(rig, changeId).map((e) => e.slice(0, 3)), "one event row whose subject is the change").toEqual([["updatePortalSupplier", "supplier_change", changeId]]);
  });

  it("SVC-BILLS-PORTAL-023 a change and its event row are one transaction: no event row, no change and no pending account", { timeout: TEST_TIMEOUT_MS }, async () => {
    const changes = count(rig, "SELECT count(*) FROM supplier_change");
    const accounts = count(rig, "SELECT count(*) FROM supplier_bank_account");
    const failed = await withEventRefused(rig, "updatePortalSupplier", () =>
      rig.call("PATCH", `/v1/portal/supplier/${DELVAUX}`, { token, body: { bankAccount: { iban: "GB82 WEST 1234 5698 7654 32", holderName: "Delvaux Transport & Logistique BVBA" } } }),
    );
    expect(failed.status, "the change fails when its event row cannot be written").toBe(500);
    expect(count(rig, "SELECT count(*) FROM supplier_change"), "no change stays without its event row").toBe(changes);
    expect(count(rig, "SELECT count(*) FROM supplier_bank_account"), "no pending account either").toBe(accounts);
  });

  it("SVC-BILLS-PORTAL-020 another supplier's record, a bad IBAN and an empty change are refused, storing nothing", { timeout: TEST_TIMEOUT_MS }, async () => {
    const before = count(rig, "SELECT count(*) FROM supplier_change");
    const other = await rig.call("PATCH", `/v1/portal/supplier/${ELEC}`, { token, body: { bankAccount: { iban: NEW_IBAN, holderName: "x" } } });
    expect(refusal(other), "Elec Benelux's record").toBe("404 not_found");
    const bad = await rig.call("PATCH", `/v1/portal/supplier/${DELVAUX}`, { token, body: { bankAccount: { iban: "BE00 1234", holderName: "x" } } });
    expect(refusal(bad), "an IBAN that is not one").toBe("400 invalid");
    const wrongIso = await rig.call("PATCH", `/v1/portal/supplier/${DELVAUX}`, { token, body: { bankAccount: { iban: WRONG_ISO, holderName: "x" } } });
    expect(refusal(wrongIso), "a wrong ISO check digit (a typo never reaches the approval screen)").toBe("400 invalid");
    const wrongBelgian = await rig.call("PATCH", `/v1/portal/supplier/${DELVAUX}`, { token, body: { bankAccount: { iban: WRONG_BELGIAN, holderName: "x" } } });
    expect(refusal(wrongBelgian), "a wrong Belgian check digit").toBe("400 invalid");
    const empty = await rig.call("PATCH", `/v1/portal/supplier/${DELVAUX}`, { token, body: {} });
    expect(refusal(empty), "a change with nothing in it").toBe("400 invalid");
    const extra = await rig.call("PATCH", `/v1/portal/supplier/${DELVAUX}`, { token, body: { knownIbans: [NEW_IBAN] } });
    expect(refusal(extra), "a field the portal may not set").toBe("400 invalid");
    expect(count(rig, "SELECT count(*) FROM supplier_change"), "no change stored").toBe(before);
  });

  it("SVC-BILLS-PORTAL-021 a details change also waits for approval and changes nothing yet", { timeout: TEST_TIMEOUT_MS }, async () => {
    const [nameBefore, emailBefore] = rig.sql(`SELECT name, email FROM supplier WHERE id = ${lit(DELVAUX)}`)[0]!;
    const changed = await rig.call("PATCH", `/v1/portal/supplier/${DELVAUX}`, { token, body: { details: { name: "Delvaux Transport NV", email: "compta@delvaux-transport.example" } } });
    expect(changed.status, changed.text.slice(0, 300)).toBe(200);
    const change = (changed.body as { supplierChange?: { id?: string; state?: string } }).supplierChange;
    expect(change?.state).toBe("pending");
    expect(JSON.parse(rig.sql(`SELECT fields::text FROM supplier_change WHERE id = ${lit(change?.id ?? "")}`)[0]![0]!), "each field with its old and new value").toEqual([
      { field: "name", old: nameBefore, new: "Delvaux Transport NV" },
      { field: "email", old: emailBefore, new: "compta@delvaux-transport.example" },
    ]);
    expect(rig.sql(`SELECT name FROM supplier WHERE id = ${lit(DELVAUX)}`)[0]?.[0], "the name waits for approval").toBe(nameBefore);
  });

  it("SVC-BILLS-PORTAL-022 tax details from the portal wait for approval and change nothing yet", { timeout: TEST_TIMEOUT_MS }, async () => {
    const before = rig.sql(`SELECT coalesce(enterprise_number, '-'), coalesce(vat_number, '-') FROM supplier WHERE id = ${lit(DELVAUX)}`)[0];
    const addressBefore = rig.sql(`SELECT coalesce(address::text, 'null') FROM supplier WHERE id = ${lit(DELVAUX)}`)[0]![0]!;
    const taxDetails = { enterpriseNumber: "0000.000.097", vatNumber: "BE0000000097", address: { street: "Rue de l'Exemple 1", postalCode: "1000", city: "Bruxelles", country: "BE" } };
    const changed = await rig.call("PATCH", `/v1/portal/supplier/${DELVAUX}`, { token, body: { taxDetails } });
    expect(changed.status, changed.text.slice(0, 300)).toBe(200);
    const id = (changed.body as { supplierChange?: { id?: string } }).supplierChange?.id ?? "";
    expect(rig.sql(`SELECT state FROM supplier_change WHERE id = ${lit(id)}`)[0]).toEqual(["pending"]);
    expect(JSON.parse(rig.sql(`SELECT fields::text FROM supplier_change WHERE id = ${lit(id)}`)[0]![0]!), "each tax field with its old and new value").toEqual([
      { field: "enterpriseNumber", old: before![0] === "-" ? null : before![0], new: "0000.000.097" },
      { field: "vatNumber", old: before![1] === "-" ? null : before![1], new: "BE0000000097" },
      { field: "address", old: JSON.parse(addressBefore) as unknown, new: taxDetails.address },
    ]);
    expect(rig.sql(`SELECT coalesce(enterprise_number, '-'), coalesce(vat_number, '-') FROM supplier WHERE id = ${lit(DELVAUX)}`)[0], "the supplier record is untouched").toEqual(before);
    const national = await rig.call("PATCH", `/v1/portal/supplier/${DELVAUX}`, { token, body: { taxDetails: { nationalNumber: "99.99.99-999.99" } } });
    expect(refusal(national), "a company sends no national number").toBe("400 invalid");
  });

  it("BILL-80 a person beneficiary with no national number shows 'missing for 281.50' from the stored supplier", { timeout: TEST_TIMEOUT_MS }, async () => {
    // An invented person beneficiary, added by SQL; its national number is filled after the first check.
    const org = rig.sql(`SELECT organisation_id FROM supplier WHERE id = ${lit(DELVAUX)}`)[0]![0]!;
    rig.sql(`INSERT INTO supplier (id, organisation_id, name, email_domains, known_ibans, kind, tax_beneficiary, national_number, address)
      VALUES ('sup_bp080pers1', ${lit(org)}, 'Studio Verhaegen', '{}', '{}', 'person', true, NULL, '{"street":"Rue de l''Exemple 2","postalCode":"1000","city":"Bruxelles","country":"BE"}'::jsonb)`);
    expect(await taxDetailsOf(db, org, "sup_bp080pers1")).toEqual({ missing: ["national number"], label: "national number missing for 281.50" });
    rig.sql(`UPDATE supplier SET national_number = '99.99.99-999.99' WHERE id = 'sup_bp080pers1'`);
    expect(await taxDetailsOf(db, org, "sup_bp080pers1"), "control: filled").toEqual({ missing: [], label: null });
    rig.sql(`UPDATE supplier SET address = '{}'::jsonb WHERE id = 'sup_bp080pers1'`);
    expect((await taxDetailsOf(db, org, "sup_bp080pers1")).missing, "an empty address counts as missing").toEqual(["address"]);
    await expect(taxDetailsOf(db, "org_nosuchorg01", "sup_bp080pers1"), "another organisation's supplier").rejects.toMatchObject({ code: "not_found" });
  });

  it("SVC-BILLS-PORTAL-024 a person supplier's new national number waits as a change; its previous one is kept masked (last 2 characters)", { timeout: TEST_TIMEOUT_MS }, async () => {
    // An invented person supplier with its own billing address, so the portal speaks for it; numbers with no real date.
    const org = rig.sql(`SELECT organisation_id FROM supplier WHERE id = ${lit(DELVAUX)}`)[0]![0]!;
    const PERSON = "sup_bp024pers1";
    const EMAIL = "studio-bp024@verhaegen.example";
    const PREVIOUS = "99.99.99-999.12";
    const NEXT = "99.99.99-999.34";
    rig.sql(`INSERT INTO supplier (id, organisation_id, name, email, email_domains, known_ibans, kind, tax_beneficiary, national_number)
      VALUES ('${PERSON}', ${lit(org)}, 'Studio Verhaegen', '${EMAIL}', '{}', '{}', 'person', true, '${PREVIOUS}')`);
    const own = (await portalSignIn(rig, EMAIL)).token;
    const changed = await rig.call("PATCH", `/v1/portal/supplier/${PERSON}`, { token: own, body: { taxDetails: { nationalNumber: NEXT } } });
    expect(changed.status, `a person supplier may send a national number: ${changed.text.slice(0, 200)}`).toBe(200);
    const id = (changed.body as { supplierChange?: { id?: string } }).supplierChange?.id ?? "";
    expect(JSON.parse(rig.sql(`SELECT fields::text FROM supplier_change WHERE id = ${lit(id)}`)[0]![0]!), "the previous number masked, the new one whole").toEqual([
      { field: "nationalNumber", old: "***12", new: NEXT },
    ]);
    expect(count(rig, `SELECT count(*) FROM supplier_change WHERE fields::text LIKE '%${PREVIOUS}%'`), "the previous number is in no change row").toBe(0);
    expect(count(rig, `SELECT count(*) FROM event_log e WHERE e::text LIKE '%${PREVIOUS}%'`), "nor in an event row").toBe(0);
    expect(changed.text, "nor in the answer").not.toContain(PREVIOUS);
    expect(rig.sql(`SELECT national_number FROM supplier WHERE id = '${PERSON}'`)[0]![0], "the supplier record keeps its number until a decision").toBe(PREVIOUS);
  });
});
