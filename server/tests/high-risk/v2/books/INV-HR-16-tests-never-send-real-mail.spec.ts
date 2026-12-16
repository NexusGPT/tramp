// Protects docs/spec/receivables.md section 9, row 16: tests never send real mail.
/**
 * Row (area file): The test settings refuse to start when the mail adapter is live and not the sink.
 * Fails first on: the stub service (sendInvoice answers 501 not_built).
 * Fails on the built service if: a service started by a test with TRAMP_MAIL_LIVE=yes builds a live mail adapter.
 * Positive control: the same start with TRAMP_MAIL_LIVE=no works and its mail port is the sink (sent() answers).
 */
import { expect } from "vitest";
import { RIG_TIMEOUT_MS, booksRig, expectBuilt, booksGate } from "./kit.js";

const gate = booksGate(["sendInvoice"]);

gate.it("TESTS-MONEY-BOOKS-076 INV-HR-16 a test start with the live mail adapter is refused; the sink start works", { timeout: RIG_TIMEOUT_MS }, async () => {
  const sink = await booksRig("inv16sink");
  try {
    await expectBuilt(sink, ["sendInvoice"]);
    expect(Array.isArray(await sink.ports.mail.sent()), "control: the test start uses the sink").toBe(true);
  } finally {
    await sink.close();
  }
  let started: { close(): Promise<void> } | null = null;
  let refusal: unknown = null;
  try {
    started = await booksRig("inv16live", { envExtra: { TRAMP_MAIL_LIVE: "yes", TRAMP_SENDER_LIVE: "yes" } });
  } catch (e) {
    refusal = e;
  } finally {
    await started?.close();
  }
  expect(refusal, "a test service with the live mail adapter must refuse to start").not.toBeNull();
  expect(String(refusal), "the refusal names the mail adapter").toMatch(/mail/i);
});
