/**
 * HR-BILL-01, docs/spec/bill-pay.md section 9, row "A bill paid twice":
 * "Two taps on Release for the Elec Benelux order of €1,092.18 make one bank call; the second answers `conflict`."
 *
 * Red on the stubs: createPaymentRun answers 501 not_built.
 * Fails on a built service if: release has no once-only guard (two bank calls), or the second tap answers 200.
 * Positive control: the one bank call goes to Elec Benelux's IBAN for exactly €1,092.18.
 */
import { expect } from "vitest";
import { bankCallsTo, call, done, hr, idOf, refused, SEED, signInMarc } from "../kit.js";

hr("HR-BILL-01", "bill-pay.md", "A bill paid twice", ["createPaymentRun", "releasePaymentRun"], async (rig) => {
  const marc = await signInMarc(rig);
  const run = await call(rig, marc, "createPaymentRun", { body: { name: "HR-BILL-01 run", billIds: [SEED.bill.elec] } });
  done(run, "createPaymentRun", "Marc puts the Elec Benelux bill (€1,092.18, both approvals given) in a run");
  const batchId = idOf(run.body, "payment_batch", "createPaymentRun");

  const release = () => call(rig, marc, "releasePaymentRun", { params: { batchId }, body: { requestedDate: "2026-11-17" } });
  const [a, b] = await Promise.all([release(), release()]);
  const statuses = [a.status, b.status].sort();
  expect(statuses, `two taps on Release: one 200 and one 409; got ${a.status} ${a.text.slice(0, 150)} | ${b.status} ${b.text.slice(0, 150)}`).toEqual([200, 409]);
  refused(a.status === 409 ? a : b, "conflict", "the second tap on Release");
  expect(bankCallsTo(rig, SEED.iban.elecBenelux), "one bank call to Elec Benelux").toBe(1);
  expect(rig.bankCalls.find((c) => c.toIban.replace(/\s+/g, "") === SEED.iban.elecBenelux.replace(/\s+/g, ""))?.amount.cents, "control: the call pays €1,092.18").toBe(109218);
}, { bankDelayMs: 300 });
