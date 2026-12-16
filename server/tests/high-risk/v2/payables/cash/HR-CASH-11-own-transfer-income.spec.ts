/**
 * HR-CASH-11, docs/spec/cash-forecast.md section 9, row "An own transfer counted as income":
 * "A €4,379.45 Lumen → Aurore move leaves the group total unchanged."
 *
 * Red on the stubs: getCashForecast answers 501 not_built.
 * Fails on a built service if: the group forecast counts the move as income of Aurore and not as an outflow of Lumen.
 * Positive control: Aurore's own total changes by the move.
 */
import { expect } from "vitest";
import { approveItem, call, done, hr, person, SEED, signInMarc, taskOf } from "../kit.js";
import { cashAccount, forecastTotal, topUp } from "./cash.js";

hr("HR-CASH-11", "cash-forecast.md", "An own transfer counted as income", ["getCashForecast", "listCashAccounts", "startCashTransfer", "listApprovals", "approveItem", "createCashTransferPaymentOrder", "refreshCashForecast"], async (rig) => {
  const marc = await signInMarc(rig);
  const groupBefore = await forecastTotal(rig, marc, "group");
  const auroreBefore = await forecastTotal(rig, marc, SEED.aurore);
  const paul = await person(rig, marc, "Paul Renard", "finance_lead", "organisation");
  const transferId = await topUp(rig, marc, await cashAccount(rig, marc, "2204"));
  const t = await taskOf(rig, paul, transferId);
  done(await approveItem(rig, paul, t.flowId, t.taskId), "approveItem", "Paul approves the top-up");
  done(await call(rig, marc, "createCashTransferPaymentOrder", { params: { cashTransferId: transferId } }), "createCashTransferPaymentOrder", "the move is handed to the bank app");
  done(await call(rig, marc, "refreshCashForecast", { body: { scope: "group" } }), "refreshCashForecast", "refresh");
  expect(await forecastTotal(rig, marc, "group"), "the group total is unchanged").toBe(groupBefore);
  expect(await forecastTotal(rig, marc, SEED.aurore), "control: Aurore's own total moves").not.toBe(auroreBefore);
});
