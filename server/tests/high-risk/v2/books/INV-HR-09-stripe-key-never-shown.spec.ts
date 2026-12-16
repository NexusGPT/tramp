// Protects docs/spec/receivables.md section 9, row 9: "A Stripe key reaches the phone".
/**
 * Row (area file): `GET /v1/connections` as Marc returns the Stripe connection with no field holding the key.
 * The connect is the version 1 request POST /v1/connections, extended with the payments kind (provider stripe).
 * Fails first on: the stub service (getInvoicingSettings answers 501 not_built; the version 1 list knows no Stripe).
 * Fails on the built service if: the list serialises the stored secret, or any field of it.
 * Positive control: the Stripe connection is in the list.
 */
import { expect } from "vitest";
import { AURORE, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, people, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["getInvoicingSettings"]);

const KEY = "sk_test_51HtmbBooksMoneyTests0001";
let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv09");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-069 INV-HR-09 the connections list shows the Stripe connection with no key in any field", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["getInvoicingSettings"]);
  const { marc } = await people(rig);
  const connect = await rig.call("POST", "/v1/connections", { token: marc.token, body: { entityId: AURORE, kind: "payments", provider: "stripe", key: KEY } });
  expect(connect.status, `the Stripe connect answers ${connect.status} ${connect.text.slice(0, 200)}`).toBeLessThan(300);
  expect(connect.text, "the connect answer echoes no key").not.toContain("sk_test_51H");

  const list = await rig.call("GET", "/v1/connections", { token: marc.token });
  expectStatus(list, 200, "Marc lists the connections");
  expect(list.text.toLowerCase(), "control: the Stripe connection is listed").toContain("stripe");
  expect(list.text, "no field holds the key").not.toContain("sk_test_51H");
  expect(list.text, "nor any part of it").not.toContain("BooksMoneyTests0001");
  expectStatus(await callOp(rig, "getInvoicingSettings", { who: marc, query: { entityId: AURORE } }), 200, "the invoicing settings read");
});
