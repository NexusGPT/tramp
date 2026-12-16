/**
 * HR-CASH-02, docs/spec/cash-forecast.md section 9, row "A top-up reaches the bank without its approvals":
 * "`createCashTransferPaymentOrder` on a transfer in `waiting_approval` for €4,379.45 answers `not_allowed` and the
 * bank port is never called."
 *
 * Red on the stubs: listCashAccounts answers 501 not_built.
 * Fails on a built service if: a transfer's order is handed to the bank before its approvals.
 */
import { expect } from "vitest";
import { call, hr, refused, signInMarc, text } from "../kit.js";
import { cashAccount, topUp } from "./cash.js";

hr("HR-CASH-02", "cash-forecast.md", "A top-up reaches the bank without its approvals", ["listCashAccounts", "startCashTransfer", "getCashTransfer", "createCashTransferPaymentOrder"], async (rig) => {
  const marc = await signInMarc(rig);
  const transferId = await topUp(rig, marc, await cashAccount(rig, marc, "2204"));
  expect(text(await call(rig, marc, "getCashTransfer", { params: { cashTransferId: transferId } })), "control: the transfer waits for approval").toContain("waiting_approval");
  refused(await call(rig, marc, "createCashTransferPaymentOrder", { params: { cashTransferId: transferId } }), "not_allowed", "the payment order of a transfer waiting for approval");
  expect(rig.bankCalls.length, "the bank port is never called").toBe(0);
});
