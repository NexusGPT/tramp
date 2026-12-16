/**
 * HR-BILL-09, docs/spec/bill-pay.md section 9, row "A saved supplier-portal password leaks":
 * "`GET /v1/bill-intake` returns the login's name and url, and no field holds the secret; the event log holds no
 * secret." Section 6: saveSupplierLogin stores url, username, secret; "the secret never returned".
 *
 * Red on the stubs: saveSupplierLogin answers 501 not_built.
 * Fails on a built service if: any answer or any event_log detail carries the secret.
 * Positive controls: the intake settings name the login (username and url); the event log grew with the save.
 */
import { expect } from "vitest";
import { call, count, done, hr, SEED, signInMarc } from "../kit.js";

const SECRET = "Hr-Bill-09-Secret-7f3k9q";

hr("HR-BILL-09", "bill-pay.md", "A saved supplier-portal password leaks", ["saveSupplierLogin", "getBillIntake"], async (rig) => {
  const marc = await signInMarc(rig);
  const eventsBefore = count(rig, "SELECT count(*) FROM event_log");
  const saved = await call(rig, marc, "saveSupplierLogin", { params: { supplierId: SEED.supplier.delvaux }, body: { url: "https://portal.delvaux-transport.example/login", username: "aurore-compta", secret: SECRET } });
  done(saved, "saveSupplierLogin", "Marc saves Delvaux's portal login");
  expect(saved.text, "the save answer holds no secret").not.toContain(SECRET);

  const intake = await call(rig, marc, "getBillIntake");
  done(intake, "getBillIntake", "Marc reads the bill intake settings");
  expect(intake.text, "control: the login's name is shown").toContain("aurore-compta");
  expect(intake.text, "control: the login's url is shown").toContain("portal.delvaux-transport.example");
  expect(intake.text, "no field holds the secret").not.toContain(SECRET);

  expect(count(rig, "SELECT count(*) FROM event_log"), "control: the save wrote to the event log").toBeGreaterThan(eventsBefore);
  expect(count(rig, `SELECT count(*) FROM event_log WHERE detail::text LIKE '%${SECRET}%'`), "the event log holds no secret").toBe(0);
});
