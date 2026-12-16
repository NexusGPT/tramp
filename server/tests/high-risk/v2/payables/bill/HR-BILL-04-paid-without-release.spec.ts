/**
 * HR-BILL-04, docs/spec/bill-pay.md section 9, row "Paid without release":
 * "With a release step on, `createPaymentOrder` for Brasserie Lumen's €2,493.26 makes no bank call before the
 * release approval." BILL-51: a release policy puts each payment order through the spine 4 engine with subject
 * type `payment_release` (approvals.md rows 1 and 2, APR-39); the subject id is the payment order's po_ id.
 *
 * Red on the stubs: createPolicy answers 501 not_built.
 * Fails on a built service if: the order is handed to the bank before its release step is approved.
 * Positive control: Paul (finance lead, named on the release step) approves; then exactly one bank call follows.
 */
import { expect } from "vitest";
import { approveItem, bankCallsTo, call, done, hr, idsOf, person, publishPolicy, SEED, signInMarc, taskOf } from "../kit.js";

hr("HR-BILL-04", "bill-pay.md", "Paid without release", ["createPolicy", "saveDraft", "publishPolicy", "createPaymentOrder", "listApprovals", "approveItem", "v2-bills-pay"], async (rig) => {
  const marc = await signInMarc(rig);
  const paul = await person(rig, marc, "Paul Renard", "finance_lead", "organisation");
  const { answer } = await publishPolicy(rig, marc, { entityId: SEED.aurore, subjectType: "payment_release", steps: [{ personIds: [paul.personId] }] });
  done(answer, "publishPolicy", "Marc publishes Aurore's release policy (one step: Paul)");

  const paid = await call(rig, marc, "createPaymentOrder", { params: { billId: SEED.bill.brasserie }, body: {} });
  done(paid, "createPaymentOrder", "Marc pays Brasserie Lumen's €2,493.26");
  expect(bankCallsTo(rig, SEED.iban.brasserie), "no bank call before the release approval").toBe(0);
  const orderId = idsOf(paid.body, "prefix:po")[0];
  expect(orderId, "the answer names the payment order").toBeDefined();

  const { flowId, taskId } = await taskOf(rig, paul, orderId!);
  done(await approveItem(rig, paul, flowId, taskId), "approveItem", "control: Paul releases the order");
  expect(bankCallsTo(rig, SEED.iban.brasserie), "control: one bank call after the release").toBe(1);
});
