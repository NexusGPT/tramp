/**
 * HR-BILL-11, docs/spec/bill-pay.md section 9, row "A creator approves through bulk approval":
 * "Camille ticks a bill she added and Delvaux; the answer approves Delvaux only and lists hers with 'you added it'."
 *
 * Red on the stubs: approveBills answers 501 not_built.
 * Fails on a built service if: bulk approval skips the own-item rule of the single approve.
 * Positive control: Delvaux moves to step 2 with Camille's approval row.
 */
import { expect } from "vitest";
import { addBill, call, count, done, getBill, hr, lit, money, readValues, SEED, signInCamille } from "../kit.js";

hr("HR-BILL-11", "bill-pay.md", "A creator approves through bulk approval", ["approveBills"], async (rig) => {
  const camille = await signInCamille(rig);
  const mine = await addBill(rig, camille, SEED.aurore, "papeterie-hr11");
  const delvaux = await getBill(rig, camille, SEED.bill.delvaux);
  const answer = await call(rig, camille, "approveBills", { body: { billIds: [mine, SEED.bill.delvaux], warningsShown: { [mine]: [], [SEED.bill.delvaux]: delvaux.warnings } } });
  done(answer, "approveBills", "Camille approves both ticked bills");
  expect(answer.text, "her own bill is listed with 'you added it'").toContain("you added it");
  expect(count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(mine)}`), "no approval row on the bill she added").toBe(0);
  expect(count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(SEED.bill.delvaux)}`), "control: one approval row on Delvaux").toBe(1);
  expect((await getBill(rig, camille, SEED.bill.delvaux)).approval.currentStep, "control: Delvaux is at step 2").toBe(2);
}, { fixtures: { "papeterie-hr11": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-HR11", total: money(12000), dueOn: "2026-12-10", iban: "BE30 0000 0000 0118" }) } });
