/**
 * HR-BILL-13, docs/spec/bill-pay.md section 9, row "A dismissed red alert with no reason":
 * "Dismissing Delvaux's red new-account alert with an empty reason answers `invalid`." Section 6: dismissAlert,
 * reason "required for red".
 *
 * Red on the stubs: the bill answer carries no `bill_alert` id (version 1), and dismissAlert answers 501.
 * Fails on a built service if: an empty or missing reason dismisses a red alert.
 * Positive control: with a reason, the alert is dismissed.
 */
import { expect } from "vitest";
import { call, done, hr, idsOf, refused, SEED, signInMarc } from "../kit.js";

hr("HR-BILL-13", "bill-pay.md", "A dismissed red alert with no reason", ["dismissAlert"], async (rig) => {
  const marc = await signInMarc(rig);
  const bill = await call(rig, marc, "getBill", { params: { billId: SEED.bill.delvaux } });
  done(bill, "getBill", "Marc opens DT-2026-118");
  const alertId = idsOf(bill.body, "bill_alert")[0];
  expect(alertId, `DT-2026-118 carries its red new-account alert: ${bill.text.slice(0, 200)}`).toBeDefined();
  const dismiss = (body: unknown) => call(rig, marc, "dismissAlert", { params: { billId: SEED.bill.delvaux, alertId: alertId! }, body });
  refused(await dismiss({ reason: "" }), "invalid", "dismiss with an empty reason");
  refused(await dismiss({ reason: "   " }), "invalid", "dismiss with a blank reason");
  refused(await dismiss({}), "invalid", "dismiss with no reason");
  done(await dismiss({ reason: "Called Delvaux on its known number: the new account is theirs" }), "dismissAlert", "control: dismiss with a reason");
});
