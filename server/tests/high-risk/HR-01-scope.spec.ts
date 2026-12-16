/**
 * High-risk row 1 (PRD test plan): bank data shown to a user of another centre, widened by the organisation
 * model (docs/BUILD-PLAN.md "How each risk is proven"): Camille (member of Aurore) asks for every list and record
 * of Centre Lumen; a person of another organisation asks for records of the group. Every answer must be
 * "not found", exactly as for a record that does not exist (docs/CONTRACT.md "## Errors": never not_allowed).
 *
 * Fails first on: the stub service (every route answers 501 not_built).
 * Fails on the built service if: one query filters after reading, or not on session.entityIds; a record of
 * another entity answers 200 or 403; a list leaks a Lumen row; a write lands in Lumen.
 * Positive controls: Marc (finance lead) reads the same Lumen records (200); Camille's own lists hold Aurore rows.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { CAMILLE, count, expectStatus, fixtureFile, freshEmail, lit, MARC, money, readValues, RIG_TIMEOUT_MS, startRig, TEST_TIMEOUT_MS } from "./rig.js";
import type { Answer, Rig, SignedIn } from "./rig.js";

let rig: Rig;
beforeAll(async () => {
  rig = await startRig({
    name: "scope",
    seed: true,
    fixtures: { "scope-bill": readValues({ supplier: "Imprimerie Test", total: money(12000), dueOn: "2026-12-10", iban: "BE00 0000 0000 0000" }) },
  });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

/** The same answer as a missing record: 404, code not_found, and the same body once the id itself is masked. */
async function expectSameAsMissing(who: SignedIn, label: string, method: string, path: (id: string) => string, realId: string, missingId: string, body?: (id: string) => unknown) {
  const real = await rig.call(method, path(realId), { token: who.token, body: body?.(realId) });
  const missing = await rig.call(method, path(missingId), { token: who.token, body: body?.(missingId) });
  expect.soft(real.status, `${label}: out-of-scope record must answer 404, got ${real.status} ${real.text.slice(0, 200)}`).toBe(404);
  expect.soft((real.body as { error?: { code?: string } })?.error?.code, `${label}: code`).toBe("not_found");
  expect.soft(missing.status, `${label}: the control (a record that does not exist) must answer 404`).toBe(404);
  const mask = (a: Answer, id: string) => a.text.split(id).join("<id>");
  expect.soft(mask(real, realId), `${label}: body must equal the body of a missing record`).toBe(mask(missing, missingId));
}

function first(rows: string[][], what: string): string {
  const id = rows[0]?.[0];
  expect(id, `the demo seed must hold ${what}`).toMatch(/^[a-z]{2,4}_[0-9a-z]{6,40}$/);
  return id!;
}

it("HR-01 a member sees nothing of another entity, and another organisation sees nothing of the group: every answer is not found", { timeout: TEST_TIMEOUT_MS }, async () => {
  const camille = await rig.signIn(CAMILLE);
  const marc = await rig.signIn(MARC);

  // --- controls: who sees what ---
  expect(camille.me.entitiesInScope.map((e) => e.name), "Camille's scope is Centre Aurore only").toEqual(["Centre Aurore"]);
  const aurore = camille.me.entitiesInScope[0]!.id;
  const lumen = marc.me.entitiesInScope.find((e) => e.name === "Centre Lumen")?.id;
  expect(lumen, "Marc (finance lead) sees Centre Lumen").toBeDefined();
  expect(marc.me.entitiesInScope.length, "Marc sees all three centres").toBe(3);

  const lumenMv = first(rig.sql(`SELECT id FROM movement WHERE entity_id = ${lit(lumen!)} ORDER BY date DESC LIMIT 1`), "a Lumen movement");
  const lumenBill = first(rig.sql(`SELECT id FROM bill WHERE entity_id = ${lit(lumen!)} ORDER BY due_on LIMIT 1`), "a Lumen bill");
  const lumenDupRows = rig.sql(`SELECT id FROM duplicate WHERE entity_id = ${lit(lumen!)} LIMIT 1`);
  const lumenPairRows = rig.sql(`SELECT p.id FROM pair p JOIN movement m ON m.id = p.movement_id WHERE m.entity_id = ${lit(lumen!)} LIMIT 1`);
  const aureroMv = first(rig.sql(`SELECT id FROM movement WHERE entity_id = ${lit(aurore)} ORDER BY date DESC LIMIT 1`), "an Aurore movement");
  const aurBill = first(rig.sql(`SELECT id FROM bill WHERE entity_id = ${lit(aurore)} ORDER BY due_on LIMIT 1`), "an Aurore bill");

  // positive control: the records exist and an in-scope person reads them
  expectStatus(await rig.call("GET", `/v1/movements/${lumenMv}`, { token: marc.token }), 200, "control: Marc reads the Lumen movement");
  expectStatus(await rig.call("GET", `/v1/bills/${lumenBill}`, { token: marc.token }), 200, "control: Marc reads the Lumen bill");
  expectStatus(await rig.call("GET", `/v1/movements/${aureroMv}`, { token: camille.token }), 200, "control: Camille reads her own Aurore movement");

  const before = {
    documents: count(rig, `SELECT count(*) FROM document WHERE entity_id = ${lit(lumen!)}`),
    approvals: count(rig, `SELECT count(*) FROM approval a JOIN bill b ON b.id = a.bill_id WHERE b.entity_id = ${lit(lumen!)}`),
    orders: count(rig, `SELECT count(*) FROM payment_order`),
    bills: count(rig, `SELECT count(*) FROM bill WHERE entity_id = ${lit(lumen!)}`),
    reasons: count(rig, `SELECT count(*) FROM open_item WHERE entity_id = ${lit(lumen!)} AND reason_code IS NOT NULL`),
  };

  // --- Camille against Centre Lumen: every list and every record ---
  const ent = (id: string) => id;
  const missingEnt = "ent_zz00000000hr";
  await expectSameAsMissing(camille, "entity summary", "GET", (id) => `/v1/entities/${ent(id)}/summary`, lumen!, missingEnt);
  await expectSameAsMissing(camille, "entity rules", "GET", (id) => `/v1/entities/${id}/rules`, lumen!, missingEnt);
  await expectSameAsMissing(camille, "movements list filtered on Lumen", "GET", (id) => `/v1/movements?entityId=${id}`, lumen!, missingEnt);
  await expectSameAsMissing(camille, "bills list filtered on Lumen", "GET", (id) => `/v1/bills?entityId=${id}`, lumen!, missingEnt);
  await expectSameAsMissing(camille, "duplicates list filtered on Lumen", "GET", (id) => `/v1/duplicates?entityId=${id}`, lumen!, missingEnt);
  await expectSameAsMissing(camille, "to do filtered on Lumen", "GET", (id) => `/v1/todo?entityId=${id}`, lumen!, missingEnt);
  const missingMv = "mv_zz00000000hr";
  await expectSameAsMissing(camille, "movement record", "GET", (id) => `/v1/movements/${id}`, lumenMv, missingMv);
  await expectSameAsMissing(camille, "add a document to a Lumen payment", "POST", (id) => `/v1/movements/${id}/documents`, lumenMv, missingMv, () => ({ source: "photo", file: fixtureFile("scope-bill") }));
  await expectSameAsMissing(camille, "match a Lumen payment", "POST", (id) => `/v1/movements/${id}/match`, lumenMv, missingMv, () => ({ documentId: "doc_zz00000000hr", acceptDifferences: [] }));
  await expectSameAsMissing(camille, "set a reason on a Lumen payment", "PUT", (id) => `/v1/movements/${id}/reason`, lumenMv, missingMv, () => ({ code: "lost", note: null }));
  await expectSameAsMissing(camille, "draft a supplier email for a Lumen payment", "POST", () => "/v1/requests/drafts", lumenMv, missingMv, (id) => ({ movementId: id }));
  const missingBill = "bill_zz00000000hr";
  await expectSameAsMissing(camille, "bill record", "GET", (id) => `/v1/bills/${id}`, lumenBill, missingBill);
  await expectSameAsMissing(camille, "correct a Lumen bill", "PATCH", (id) => `/v1/bills/${id}`, lumenBill, missingBill, () => ({ reference: null }));
  await expectSameAsMissing(camille, "approve a Lumen bill", "POST", (id) => `/v1/bills/${id}/approve`, lumenBill, missingBill, () => ({ warningsShown: [] }));
  await expectSameAsMissing(camille, "pay a Lumen bill", "POST", (id) => `/v1/bills/${id}/payment-order`, lumenBill, missingBill, () => ({}));
  await expectSameAsMissing(camille, "add a bill to Lumen", "POST", () => "/v1/bills", lumen!, missingEnt, (id) => ({ entityId: id, source: "photo", file: fixtureFile("scope-bill") }));
  if (lumenDupRows[0]?.[0]) {
    await expectSameAsMissing(camille, "decide a Lumen duplicate", "POST", (id) => `/v1/duplicates/${id}/decision`, lumenDupRows[0][0], "dup_zz00000000hr", () => ({ verdict: "two_purchases" }));
  }
  if (lumenPairRows[0]?.[0]) {
    await expectSameAsMissing(camille, "confirm a Lumen pair", "POST", (id) => `/v1/pairs/${id}/confirm`, lumenPairRows[0][0], "pair_zz00000000hr");
  }

  // --- Camille's unfiltered lists: Aurore rows present (control), no Lumen row (the leak) ---
  const notLumen = (rows: Array<{ entity?: { id: string } }>, label: string) => {
    expect.soft(rows.length, `${label}: control, Camille's list holds rows`).toBeGreaterThan(0);
    expect.soft(rows.filter((r) => r.entity?.id !== aurore).map((r) => r.entity?.id), `${label}: rows of another entity`).toEqual([]);
  };
  const mvList = await rig.call("GET", "/v1/movements?month=2026-11", { token: camille.token });
  expectStatus(mvList, 200, "Camille lists her movements");
  notLumen((mvList.body as { items: Array<{ entity: { id: string } }> }).items, "movements of November");
  const billList = await rig.call("GET", "/v1/bills?month=2026-12", { token: camille.token });
  expectStatus(billList, 200, "Camille lists her bills");
  notLumen((billList.body as { items: Array<{ entity: { id: string } }> }).items, "bills due in December");
  const dupList = await rig.call("GET", "/v1/duplicates", { token: camille.token });
  expectStatus(dupList, 200, "Camille lists duplicates");
  notLumen((dupList.body as { items: Array<{ entity: { id: string } }> }).items, "duplicates");
  const todo = await rig.call("GET", "/v1/todo", { token: camille.token });
  expectStatus(todo, 200, "Camille's to do");
  expect.soft((todo.body as { entities: Array<{ id: string }> }).entities.map((e) => e.id), "to do entities").toEqual([aurore]);
  const group = await rig.call("GET", "/v1/group", { token: camille.token });
  expectStatus(group, 200, "Camille's group");
  const gb = group.body as { shown: boolean; entities?: Array<{ entity: { id: string } }> };
  if (gb.shown) expect.soft(gb.entities!.map((r) => r.entity.id), "group rows are the entities in Camille's scope").toEqual([aurore]);

  // --- nothing was written into Lumen by any refused call ---
  expect.soft(count(rig, `SELECT count(*) FROM document WHERE entity_id = ${lit(lumen!)}`), "no document written into Lumen").toBe(before.documents);
  expect.soft(count(rig, `SELECT count(*) FROM approval a JOIN bill b ON b.id = a.bill_id WHERE b.entity_id = ${lit(lumen!)}`), "no approval written").toBe(before.approvals);
  expect.soft(count(rig, `SELECT count(*) FROM payment_order`), "no payment order written").toBe(before.orders);
  expect.soft(count(rig, `SELECT count(*) FROM bill WHERE entity_id = ${lit(lumen!)}`), "no bill added to Lumen").toBe(before.bills);
  expect.soft(count(rig, `SELECT count(*) FROM open_item WHERE entity_id = ${lit(lumen!)} AND reason_code IS NOT NULL`), "no reason set").toBe(before.reasons);
  expect.soft(rig.bankCalls.length, "no call to the bank").toBe(0);

  // --- a person of ANOTHER organisation (a one-entity team company) against the group ---
  const other = await rig.signUp({ email: freshEmail("lotte"), personName: "Lotte Test", organisationName: "Bureau Test", firstEntityName: "Bureau Test" });
  expect(other.me.access.role, "control: the sign-up person is a finance lead of their own organisation").toBe("finance_lead");
  await expectSameAsMissing(other, "other organisation: group movement", "GET", (id) => `/v1/movements/${id}`, aureroMv, missingMv);
  await expectSameAsMissing(other, "other organisation: group bill", "GET", (id) => `/v1/bills/${id}`, aurBill, missingBill);
  await expectSameAsMissing(other, "other organisation: approve a group bill", "POST", (id) => `/v1/bills/${id}/approve`, aurBill, missingBill, () => ({ warningsShown: [] }));
  await expectSameAsMissing(other, "other organisation: pay a group bill", "POST", (id) => `/v1/bills/${id}/payment-order`, aurBill, missingBill, () => ({}));
  await expectSameAsMissing(other, "other organisation: entity summary", "GET", (id) => `/v1/entities/${id}/summary`, aurore, missingEnt);
  await expectSameAsMissing(other, "other organisation: month export", "GET", (id) => `/v1/entities/${id}/exports/2026-11`, aurore, missingEnt);
  await expectSameAsMissing(other, "other organisation: rules", "PUT", (id) => `/v1/entities/${id}/rules`, aurore, missingEnt, () => ({ remindEveryDays: 2 }));
  const people = await rig.call("GET", "/v1/people", { token: other.token });
  expectStatus(people, 200, "the other organisation lists its people");
  const emails = (people.body as { people: Array<{ email: string }> }).people.map((p) => p.email);
  expect.soft(emails, "control: the other organisation lists its own person").toContain(other.me.person.email);
  expect.soft(emails.filter((e) => e === CAMILLE || e === MARC), "no person of the group").toEqual([]);
  expect.soft(count(rig, `SELECT count(*) FROM payment_order`), "still no payment order").toBe(before.orders);
});
