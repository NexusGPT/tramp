/**
 * Portal access taken away (bill-pay.md 4.13 "a supplier sees only its own records"; section 9 "A portal supplier sees
 * another supplier's data"). A supplier taken off a portal person is out of reach at the next call; revoking a
 * supplier's portal access or removing a portal person ends their sessions (401), and the supplier's billing email
 * does not bring the access back at the next sign-in, even for a portal person who still holds another supplier. When
 * a supplier's billing email changes, the old address's portal person loses that supplier. The staff routes that call
 * these functions belong to other parts; the functions are tested here, from server/src/areas/bills-portal/api.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { detachPortalEmail, invitePortalPerson, removePortalPerson, revokeSupplierPortalAccess } from "../../../src/areas/bills-portal/api.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import { codesFor, count, dbTitle, DELVAUX, DELVAUX_EMAIL, ELEC, MARC, needsDatabase, openPortalDb, portalSignIn, refusal, RIG_TIMEOUT_MS, sha256, startPortalRig, TEST_TIMEOUT_MS } from "./harness.js";

const LUMEN = "sup_brasslum1";
const ids = (body: Record<string, unknown>): string[] => (body.suppliers as Array<{ id: string }>).map((s) => s.id).sort();
import type { Rig } from "./harness.js";

describe.skipIf(!needsDatabase())(dbTitle("supplier portal: access removed"), () => {
  let rig: Rig;
  let db: CoreDatabase;
  let org: string;
  let marc: string;
  const bills = (token: string, supplierId: string) => rig.call("GET", `/v1/portal/bills?supplierId=${supplierId}`, { token });
  const now = () => rig.ports.clock.now();
  beforeAll(async () => {
    rig = await startPortalRig("bpremoval");
    db = openPortalDb(rig);
    org = rig.sql(`SELECT organisation_id FROM supplier WHERE id = '${DELVAUX}'`)[0]![0]!;
    marc = rig.sql(`SELECT id FROM person WHERE email = '${MARC}'`)[0]![0]!;
  }, RIG_TIMEOUT_MS);
  afterAll(async () => {
    await db?.close();
    await rig?.close();
  }, RIG_TIMEOUT_MS);

  it("SVC-BILLS-PORTAL-017 a supplier revoked from a portal person who still holds another one stays off at that person's next sign-in", { timeout: TEST_TIMEOUT_MS }, async () => {
    // For this test Elec Benelux bills from Delvaux's address too, so one billing email speaks for two suppliers.
    const elecEmail = rig.sql(`SELECT email FROM supplier WHERE id = '${ELEC}'`)[0]![0]!;
    rig.sql(`UPDATE supplier SET email = '${DELVAUX_EMAIL}' WHERE id = '${ELEC}'`);
    try {
      const first = await portalSignIn(rig, DELVAUX_EMAIL);
      expect(ids(first.body), "control: the billing email makes one portal person for both").toEqual([DELVAUX, ELEC].sort());
      await revokeSupplierPortalAccess(db, { organisationId: org, supplierId: ELEC, at: now() });
      const next = await portalSignIn(rig, DELVAUX_EMAIL);
      expect(ids(next.body), "the next sign-in speaks for Delvaux only: Elec's billing email does not bring it back").toEqual([DELVAUX]);
      expect(refusal(await bills(next.token, ELEC)), "Elec's bills through the new session").toBe("404 not_found");
    } finally {
      rig.sql(`UPDATE supplier SET email = '${elecEmail}' WHERE id = '${ELEC}'`);
    }
  });

  it("SVC-BILLS-PORTAL-012 a supplier taken off the portal person: the next call to its bills answers not found", { timeout: TEST_TIMEOUT_MS }, async () => {
    await portalSignIn(rig, DELVAUX_EMAIL); // the first sign-in makes Delvaux's portal person
    await invitePortalPerson(db, { organisationId: org, supplierId: ELEC, email: DELVAUX_EMAIL, invitedBy: marc });
    const both = await portalSignIn(rig, DELVAUX_EMAIL);
    expect((both.body.suppliers as Array<{ id: string }>).map((s) => s.id).sort(), "control: the session holds both").toEqual([DELVAUX, ELEC].sort());
    expect((await bills(both.token, ELEC)).status, "control: Elec's bills answer before the removal").toBe(200);
    rig.sql(`UPDATE portal_person SET supplier_ids = array_remove(supplier_ids, '${ELEC}') WHERE email = '${DELVAUX_EMAIL}'`);
    expect(refusal(await bills(both.token, ELEC)), "Elec's bills after Elec was taken off").toBe("404 not_found");
    expect((await bills(both.token, DELVAUX)).status, "control: Delvaux's bills still answer").toBe(200);
  });

  it("SVC-BILLS-PORTAL-013 revoking a supplier's portal access ends its sessions, and its billing email does not bring it back", { timeout: TEST_TIMEOUT_MS }, async () => {
    const s = await portalSignIn(rig, DELVAUX_EMAIL);
    expect((await bills(s.token, DELVAUX)).status, "control: the session works before").toBe(200);
    const ended = await revokeSupplierPortalAccess(db, { organisationId: org, supplierId: DELVAUX, at: now() });
    expect(ended.sessionsEnded, "every live session holding Delvaux ended").toBeGreaterThanOrEqual(1);
    expect(refusal(await bills(s.token, DELVAUX)), "the session after the revoke").toBe("401 signed_out");
    expect(count(rig, `SELECT count(*) FROM portal_session WHERE token_sha256 = '${sha256(s.token)}' AND revoked_at IS NOT NULL`), "the session row is revoked").toBe(1);
    expect(rig.sql(`SELECT portal_state FROM supplier WHERE id = '${DELVAUX}'`)[0]![0], "the supplier's portal state").toBe("none");
    const before = (await codesFor(rig, DELVAUX_EMAIL)).length;
    const asked = await rig.call("POST", "/v1/portal/auth/code", { body: { email: DELVAUX_EMAIL } });
    expect(asked.status, "the same answer as for any address").toBe(201);
    expect((await codesFor(rig, DELVAUX_EMAIL)).length, "no code leaves: the billing email no longer opens the portal").toBe(before);
    expect(count(rig, `SELECT count(*) FROM portal_person WHERE email = '${DELVAUX_EMAIL}' AND '${DELVAUX}' = ANY (supplier_ids)`), "Delvaux stays off its portal person").toBe(0);
    await invitePortalPerson(db, { organisationId: org, supplierId: DELVAUX, email: DELVAUX_EMAIL, invitedBy: marc });
    expect((await bills((await portalSignIn(rig, DELVAUX_EMAIL)).token, DELVAUX)).status, "control: an invite gives the access back").toBe(200);
  });

  it("SVC-BILLS-PORTAL-014 removing a portal person ends its sessions", { timeout: TEST_TIMEOUT_MS }, async () => {
    const s = await portalSignIn(rig, DELVAUX_EMAIL);
    const person = rig.sql(`SELECT id FROM portal_person WHERE email = '${DELVAUX_EMAIL}' AND organisation_id = '${org}'`)[0]![0]!;
    const ended = await removePortalPerson(db, { organisationId: org, portalPersonId: person, at: now() });
    expect(ended.sessionsEnded).toBeGreaterThanOrEqual(1);
    expect(refusal(await bills(s.token, DELVAUX)), "the session after the removal").toBe("401 signed_out");
    expect(count(rig, `SELECT count(*) FROM portal_session WHERE '${person}' = ANY (portal_person_ids) AND revoked_at IS NULL`), "no live session of that person").toBe(0);
    await expect(removePortalPerson(db, { organisationId: "org_nosuchorg01", portalPersonId: person, at: now() }), "another organisation's portal person").rejects.toMatchObject({ code: "not_found" });
  });

  it("SVC-BILLS-PORTAL-018 when a supplier's billing email changes, the old address's portal person loses it and its sessions end", { timeout: TEST_TIMEOUT_MS }, async () => {
    const OLD = "factures-oud-bp018@brasserie-lumen.example";
    const NEW = "factures-nieuw-bp018@brasserie-lumen.example";
    const lumenEmail = rig.sql(`SELECT email FROM supplier WHERE id = '${LUMEN}'`)[0]![0]!;
    rig.sql(`UPDATE supplier SET email = '${OLD}' WHERE id = '${LUMEN}'`);
    try {
      const old = await portalSignIn(rig, OLD);
      expect(ids(old.body), "control: the old address speaks for Lumen").toEqual([LUMEN]);
      // the payer changes Lumen's billing email (svc-suppliers' editSupplier, or an approved change), then tells the portal
      rig.sql(`UPDATE supplier SET email = '${NEW}' WHERE id = '${LUMEN}'`);
      const ended = await detachPortalEmail(db, { organisationId: org, supplierId: LUMEN, email: OLD, at: now() });
      expect(ended.sessionsEnded, "the old address's session holding Lumen ended").toBeGreaterThanOrEqual(1);
      expect(refusal(await bills(old.token, LUMEN)), "the old address's session").toBe("401 signed_out");
      expect(count(rig, `SELECT count(*) FROM portal_person WHERE email = '${OLD}' AND '${LUMEN}' = ANY (supplier_ids)`), "the old address's portal person no longer holds Lumen").toBe(0);
      const before = (await codesFor(rig, OLD)).length;
      await rig.call("POST", "/v1/portal/auth/code", { body: { email: OLD } });
      expect((await codesFor(rig, OLD)).length, "no code leaves for the old address").toBe(before);
      expect(ids((await portalSignIn(rig, NEW)).body), "control: the new address opens Lumen's portal").toEqual([LUMEN]);
    } finally {
      rig.sql(`UPDATE supplier SET email = '${lumenEmail}' WHERE id = '${LUMEN}'`);
    }
  });
});
