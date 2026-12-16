/**
 * HR-SUP-09, docs/spec/vendors.md section 9, row "A supplier form link shows the customer's data":
 * "`openSupplierForm` returns only the entity name, the asks and the end date; an expired token answers `not_found`,
 * like an unknown one."
 *
 * Red on the stubs: draftSupplierRequest answers 501 not_built.
 * Fails on a built service if: the open form carries amounts, people, other suppliers or bills; or an expired link
 * answers differently from an unknown one.
 * Positive control: the open form shows "Centre Aurore" and the ask.
 */
import { expect } from "vitest";
import { call, done, hr, movableClock, refused, SEED, sendSupplierForm, signInMarc, supplierFormCode } from "../kit.js";

const time = movableClock();

hr("HR-SUP-09", "vendors.md", "A supplier form link shows the customer's data", ["draftSupplierRequest", "sendSupplierRequest", "openSupplierForm", "supplierFormCode"], async (rig) => {
  const marc = await signInMarc(rig);
  const { formToken } = await sendSupplierForm(rig, marc, SEED.supplier.delvaux, SEED.aurore, ["bank_account"]);
  const code = await supplierFormCode(rig, formToken); // the form opens only with its code (SUP-25)
  const open = await call(rig, null, "openSupplierForm", { params: { token: formToken }, query: { code } });
  done(open, "openSupplierForm", "Delvaux opens the form link");
  expect(open.text, "control: the entity name").toContain("Centre Aurore");
  expect(open.text, "control: the ask").toContain("bank_account");
  for (const leak of ["DT-2026-118", "1633", "1,633", "Marc", "Camille", "Elec Benelux", "Groupe Aurore", SEED.bill.delvaux, "BE12"]) {
    expect(open.text, `the open form holds no customer data: ${leak}`).not.toContain(leak);
  }
  time.set("2027-03-01");
  const expired = await call(rig, null, "openSupplierForm", { params: { token: formToken }, query: { code } });
  const unknown = await call(rig, null, "openSupplierForm", { params: { token: "zz-unknown-form-token-0000" } });
  refused(expired, "not_found", "the expired link");
  refused(unknown, "not_found", "an unknown link");
  expect(expired.text.split(formToken).join("<t>"), "an expired link answers like an unknown one").toBe(unknown.text.split("zz-unknown-form-token-0000").join("<t>"));
}, { clock: time.clock });
