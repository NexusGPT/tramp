/**
 * HR-BILL-12, docs/spec/bill-pay.md section 9, row "Auto-approved series pays a changed account":
 * "Series bill 2 with a new IBAN goes to step 1, not to `to_pay`." Rules: BILL-58 "approves later bills alone only
 * while supplier, total and IBAN equal the first" (the APPROVED first bill, bill-pay.md:80); "Nobody approves a bill
 * they added" (bill-pay.md:527); SERIES_CREATE_DAYS_BEFORE = 10 days before the payment date.
 *
 * Red on the stubs: createSeries answers 501 not_built.
 * Fails on a built service if: the first bill approves itself, or a later bill with a changed IBAN skips approval.
 * Positive controls: bill 1 waits for a normal approval (Marc gives it); bill 2, equal to the approved bill 1, is
 * approved alone to `to_pay`; bill 3, after the IBAN changes, waits at step 1.
 */
import { expect } from "vitest";
import { approveV1, call, done, hr, lit, money, objects, runAreaJobs, SEED, signInCamille, signInMarc } from "../kit.js";

const NEW_IBAN = "BE71 0961 2345 6769"; // published example IBAN (checksum-valid, never a real person's account)

hr("HR-BILL-12", "bill-pay.md", "Auto-approved series pays a changed account", ["createSeries", "updateSeries"], async (rig) => {
  const camille = await signInCamille(rig);
  const marc = await signInMarc(rig);
  const template = { entityId: SEED.aurore, supplierId: SEED.supplier.elec, total: money(109218), iban: SEED.iban.elecBenelux, description: "Electricity, monthly" };
  const created = await call(rig, camille, "createSeries", { body: { template, frequency: "monthly", ends: { after: 6 }, approveEach: false, firstPaymentDate: "2026-11-27" } });
  done(created, "createSeries", "Camille creates a monthly Elec Benelux series, approve each off");
  const seriesId = String(objects(created.body, (o) => typeof o.id === "string")[0]?.id ?? "");
  expect(seriesId, "the series answer names its id").not.toBe("");
  const bills = () => rig.sql(`SELECT id, stage, iban FROM bill WHERE supplier_id = ${lit(SEED.supplier.elec)} AND id <> ${lit(SEED.bill.elec)} ORDER BY created_at`);

  await runAreaJobs(rig, "bills-pay", "2026-11-17");
  expect(bills().map((r) => r[1]), "bill 1 waits for a normal approval: nobody approves a bill they added").toEqual(["to_approve"]);
  done(await approveV1(rig, marc, bills()[0]![0]!), "approveBill", "control: Marc approves bill 1");
  expect(bills()[0]![1], "control: the approved bill 1 is ready to pay").toBe("to_pay");

  await runAreaJobs(rig, "bills-pay", "2026-12-17");
  expect(bills()[1]?.[1], "control: bill 2 equals the approved bill 1 and is approved alone").toBe("to_pay");

  done(await call(rig, camille, "updateSeries", { params: { seriesId }, body: { template: { ...template, iban: NEW_IBAN } } }), "updateSeries", "the series gets a new IBAN");
  await runAreaJobs(rig, "bills-pay", "2027-01-17");
  const third = bills()[2];
  expect(third, "series bill 3 is made 10 days before 27 Jan").toBeDefined();
  expect(third![2]!.replace(/\s+/g, ""), "bill 3 carries the new IBAN").toBe(NEW_IBAN.replace(/\s+/g, ""));
  expect(third![1], "bill 3 waits at step 1, not to_pay").toBe("to_approve");
});
