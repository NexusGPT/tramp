// Protects docs/spec/month-end-close.md section 9, row 11: "A signed report link stays valid too long or reaches another organisation".
/**
 * Row (area file): The 24-hour link opened at hour 25 answers `not_found`; a link of organisation A changed to B's key
 * fails its signature. The report is the reconciliation PDF (CLOSE-25: a big file comes with a signed link).
 * Fails first on: the stub service (refreshReconciliation, exportReconciliationPdf answer 501 not_built).
 * Fails on the built service if: the link carries no expiry, or its signature does not cover the organisation and file.
 * Positive control: the link works at hour 1.
 */
import { expect } from "vitest";
import { freshEmail } from "../../rig.js";
import { AURORE, AURORE_IBAN, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, booksRig, callOp, expectBuilt, expectStatus, movableClock, people, booksGate } from "./kit.js";
import type { Rig } from "./kit.js";

const gate = booksGate(["refreshReconciliation", "exportReconciliationPdf"]);

const clock = movableClock("2026-11-17T10:00:00+01:00");
let rig: Rig;
gate.beforeAll(async () => {
  rig = await booksRig("close11", { clock });
}, RIG_TIMEOUT_MS);
gate.afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

gate.it("TESTS-MONEY-BOOKS-051 CLOSE-HR-11 a report link answers not_found at hour 25 and when moved to another organisation", { timeout: TEST_TIMEOUT_MS }, async () => {
  await expectBuilt(rig, ["refreshReconciliation", "exportReconciliationPdf"]);
  const { marc } = await people(rig);
  const rec = await callOp(rig, "refreshReconciliation", { who: marc, body: { entityId: AURORE, month: "2026-10", bankAccountIban: AURORE_IBAN } });
  expectStatus(rec, 200, "refresh Aurore October");
  const reconciliationId = (rec.body as { id?: string; reconciliationId?: string }).reconciliationId ?? (rec.body as { id?: string }).id!;
  const pdf = await callOp(rig, "exportReconciliationPdf", { who: marc, params: { reconciliationId } });
  expectStatus(pdf, 200, "Marc asks for the PDF");
  const link = JSON.stringify(pdf.body).match(/"(https?:\/\/[^"]+|\/v1\/[^"]+)"/)?.[1];
  expect(link, `the answer carries a signed link: ${pdf.text.slice(0, 200)}`).toBeTruthy();
  const path = link!.replace(/^https?:\/\/[^/]+/, "");

  clock.set("2026-11-17T11:00:00+01:00");
  expectStatus(await rig.call("GET", path), 200, "control: the link works at hour 1");

  const other = await rig.signUp({ email: freshEmail("close11"), personName: "Other Owner", organisationName: "Other Group", firstEntityName: "Other Centre" });
  const moved = path.split(ORG).join(other.me.organisation.id).split(AURORE).join(other.me.entitiesInScope[0]!.id);
  const tampered = moved === path ? path.replace(/.$/, (c) => (c === "0" ? "1" : "0")) : moved;
  const t = await rig.call("GET", tampered);
  expect(t.status, `the link moved to another organisation must answer 404, answered ${t.status}`).toBe(404);

  clock.set("2026-11-18T11:00:00+01:00");
  const late = await rig.call("GET", path);
  expect(late.status, `at hour 25 the link must answer 404, answered ${late.status}`).toBe(404);
  expect((late.body as { error?: { code?: string } } | null)?.error?.code, "not_found").toBe("not_found");
});
