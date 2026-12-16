// Protects docs/spec/receivables.md section 9, row 8: "The payment page leaks a client name".
/**
 * Row (area file): `GET /pay/<token with its last character changed>` answers 404 with no seller, customer or amount in
 * the body; the stored token is a SHA-256 hash.
 * Fails first on: the stub service (sendInvoice, getInvoice, getPaymentPage answer 501 not_built).
 * Fails on the built service if: a near token reaches the page, the 404 body names anything, or the raw token is stored.
 * Positive control: the real token opens the page with the seller's name and the amount.
 */
import { createHash } from "node:crypto";
import { expect } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, arrangeCustomer, arrangeDraft, arrangeInvoicing, booksRig, callOp, expectBuilt, expectStatus, lit, people, reviewAndSend, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["sendInvoice", "getInvoice", "getPaymentPage"]);

let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("inv08");
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-068 INV-HR-08 a near payment-page token answers a bare 404; the stored token is its SHA-256", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["sendInvoice", "getInvoice", "getPaymentPage"]);
  const { marc } = await people(rig);
  await arrangeInvoicing(rig, marc);
  const inv = await arrangeDraft(rig, marc, await arrangeCustomer(rig, marc, "Cabinet Dufour SRL"));
  expectStatus(await reviewAndSend(rig, marc, inv, "finalise_only"), 200, "finalise");
  const detail = await callOp(rig, "getInvoice", { who: marc, params: { invoiceId: inv } });
  const token = detail.text.match(/\/pay\/([A-Za-z0-9_-]{16,})/)?.[1];
  expect(token, `the invoice carries its payment page link: ${detail.text.slice(0, 200)}`).toBeTruthy();

  const page = await callOp(rig, "getPaymentPage", { params: { token: token! } });
  expectStatus(page, 200, "control: the real link opens the page");
  expect(page.text, "control: it names the seller").toContain("Centre Aurore");

  const near = token!.slice(0, -1) + (token!.endsWith("A") ? "B" : "A");
  const bad = await callOp(rig, "getPaymentPage", { params: { token: near } });
  expect(bad.status, "a near token answers 404").toBe(404);
  for (const word of ["Centre Aurore", "Dufour", "1210", "1.210", "1,210", "AUR-2026"]) expect(bad.text, `the 404 body holds no ${word}`).not.toContain(word);

  const stored = rig.sql(`SELECT coalesce(payment_link_token_sha256, '') FROM invoice WHERE id = ${lit(inv)}`)[0]?.[0];
  expect(stored, "the stored value is the SHA-256 of the token").toBe(createHash("sha256").update(token!).digest("hex"));
  expect(rig.sql(`SELECT count(*) FROM invoice WHERE row_to_json(invoice)::text LIKE '%${token!.replace(/[%_]/g, "")}%'`)[0]?.[0], "the raw token is stored nowhere on the invoice").toBe("0");
});
