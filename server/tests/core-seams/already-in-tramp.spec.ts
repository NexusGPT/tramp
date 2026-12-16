/**
 * core-seams-v3 item 5 (intake CS-1, EXT-03 "Already in tramp"): adding the same file again to a payment of the same
 * company answers the document already stored with alreadyInTramp: true, and creates nothing: no document row, no
 * stored file, no second read. The real service on a scratch database with the demo seed (needs TRAMP_DATABASE_URL).
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { CAMILLE, count, expectStatus, fixtureFile, lit, money, readValues, RIG_TIMEOUT_MS, startRig, TEST_TIMEOUT_MS } from "../high-risk/rig.js";
import type { Rig } from "../high-risk/rig.js";

const GN = { supplier: "Garage Nordique", invoiceNumber: "GN-0937", date: "2026-10-15", reference: "GN-0937" };
let rig: Rig;
beforeAll(async () => {
  rig = await startRig({ name: "cs3-already", seed: true, fixtures: { "gn-same-file": readValues({ ...GN, total: money(173140) }) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => rig?.close(), RIG_TIMEOUT_MS);

it("CS3-SAME the same file twice: the second answer is the first document, alreadyInTramp: true, nothing created", { timeout: TEST_TIMEOUT_MS }, async () => {
  const camille = await rig.signIn(CAMILLE);
  const mv = "mv_gn20261017";
  const reads: string[] = [];
  const read = rig.ports.reader.read.bind(rig.ports.reader);
  rig.ports.reader.read = async (input) => (reads.push(input.fileName), read(input));
  const docs = () => count(rig, `SELECT count(*) FROM document WHERE entity_id = 'ent_aurore01'`);
  const first = await rig.call("POST", `/v1/movements/${mv}/documents`, { token: camille.token, body: { source: "photo", file: fixtureFile("gn-same-file") } });
  expectStatus(first, 201, "the first add");
  const firstId = (first.body as { document: { id: string }; alreadyInTramp?: boolean }).document.id;
  expect((first.body as { alreadyInTramp?: boolean }).alreadyInTramp, "a new file is not 'already in tramp'").toBeUndefined();
  const after1 = docs();
  const again = await rig.call("POST", `/v1/movements/${mv}/documents`, { token: camille.token, body: { source: "upload", file: fixtureFile("gn-same-file") } });
  expect([again.status, (again.body as { document?: { id: string } }).document?.id, (again.body as { alreadyInTramp?: boolean }).alreadyInTramp], again.text.slice(0, 300)).toEqual([201, firstId, true]);
  expect((again.body as { check?: { verdict: string } }).check?.verdict, "the check of the stored read against this payment").toBeDefined();
  expect(docs(), "no second document").toBe(after1);
  expect(reads.length, "read once").toBe(1);
  expect(count(rig, `SELECT count(*) FROM document WHERE id = ${lit(firstId)} AND sha256 IS NOT NULL`), "the stored hash").toBe(1);
});
