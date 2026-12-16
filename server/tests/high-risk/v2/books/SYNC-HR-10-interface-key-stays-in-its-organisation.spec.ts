// Protects docs/spec/accounting-sync.md section 9, row 10: "An interface key of organisation A reports for organisation B".
/**
 * Row (area file): `POST /v1/accounting/sync-results` with a success for a B item must answer `not_found` and change
 * nothing. The interface key is a developer token of organisation A (developer-platform.md: an app, then
 * POST /v1/oauth/token), with the route's scope from the contract (accounting:write).
 * Fails first on: the stub service (reportSyncResults, createDevApp, createToken answer 501 not_built).
 * Fails on the built service if: the report looks sync items up by id alone, not by the token's organisation.
 * Positive control: the same report for A's own item answers 200 and records it synced.
 */
import { expect } from "vitest";
import { freshEmail } from "../../rig.js";
import { AURORE, MV_GARAGE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, devToken, errorCode, expectBuilt, expectStatus, lit, people, routeOf, seedOdooConnection, seedStore, seedSyncItem, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["reportSyncResults", "createDevApp", "createToken"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("sync10");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-030 SYNC-HR-10 organisation A's interface key cannot report a sync result for B's item", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["reportSyncResults", "createDevApp", "createToken"]);
  const conA = seedOdooConnection(rig, 1, AURORE, "1");
  const itemA = seedSyncItem(rig, { n: 1, subjectId: MV_GARAGE, connectionId: conA, state: "queued", cents: 173140 });
  const b = await rig.signUp({ email: freshEmail("sync10"), personName: "Other Owner", organisationName: "Other Group", firstEntityName: "Other Centre" });
  const entB = b.me.entitiesInScope[0]!.id;
  const conB = seedOdooConnection(rig, 2, entB, "9");
  seedStore(rig, "movement", { id: "mv_testsmoneybo0002", entityId: entB, bankAccountIban: "BE00 0000 0000 0002", date: "2026-11-10", time: null, direction: "out", amount: { cents: 9900, currency: "EUR" }, counterparty: "Other Supplier", counterpartyIban: null, reference: null, bankId: "TMB-B-2" });
  const itemB = seedSyncItem(rig, { n: 2, organisationId: b.me.organisation.id, subjectId: "mv_testsmoneybo0002", connectionId: conB, state: "queued", cents: 9900 });
  const { marc } = await people(rig);
  const scope = routeOf("reportSyncResults").scope;
  const keyA = await devToken(rig, marc, scope ? [scope] : []);
  const stateOf = (id: string) => rig.sql(`SELECT state, coalesce(remote_id, '') FROM sync_item WHERE id = ${lit(id)}`)[0];

  const forB = await callOp(rig, "reportSyncResults", { who: keyA, body: { idempotencyKey: "tmb-report-b", successes: [{ id: itemB, remoteId: "account.move,777", remoteLink: null }], failures: [] } });
  expect(forB.status, `a report for B's item must be 404, answered ${forB.status} ${forB.text.slice(0, 200)}`).toBe(404);
  expect(errorCode(forB), "not_found").toBe("not_found");
  expect(stateOf(itemB), "B's item is unchanged").toEqual(["queued", ""]);

  expectStatus(await callOp(rig, "reportSyncResults", { who: keyA, body: { idempotencyKey: "tmb-report-a", successes: [{ id: itemA, remoteId: "account.move,778", remoteLink: null }], failures: [] } }), 200, "control: A reports its own item");
  expect(stateOf(itemA)?.[0], "control: A's item is synced").toBe("synced");
});
