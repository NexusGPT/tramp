/**
 * HR-CASH-03, docs/spec/cash-forecast.md section 9, row "A top-up paid twice":
 * "Two `createCashTransferPaymentOrder` calls on `ctf_aur20261117` create one live `payment_order`; the second
 * answers `conflict`. After the first order `failed`, a third call creates one new order and both stay on record."
 * (Version 1's order state for a failed order is `refused_by_bank`; the test writes it as the bank would.)
 *
 * Red on the stubs: listCashAccounts answers 501 not_built.
 */
import { expect } from "vitest";
import { approveItem, call, done, hr, idsOf, lit, person, refused, signInMarc, taskOf } from "../kit.js";
import { cashAccount, topUp } from "./cash.js";

hr("HR-CASH-03", "cash-forecast.md", "A top-up paid twice", ["listCashAccounts", "startCashTransfer", "listApprovals", "approveItem", "createCashTransferPaymentOrder", "getCashTransfer"], async (rig) => {
  const marc = await signInMarc(rig);
  const paul = await person(rig, marc, "Paul Renard", "finance_lead", "organisation");
  const transferId = await topUp(rig, marc, await cashAccount(rig, marc, "2204"));
  const t = await taskOf(rig, paul, transferId);
  done(await approveItem(rig, paul, t.flowId, t.taskId), "approveItem", "Paul approves the top-up");
  const order = () => call(rig, marc, "createCashTransferPaymentOrder", { params: { cashTransferId: transferId } });
  const [x, y] = await Promise.all([order(), order()]);
  expect([x.status, y.status].sort(), `one order, one conflict: ${x.status} | ${y.status}`).toEqual([201, 409]);
  refused(x.status === 409 ? x : y, "conflict", "the second call");
  const first = idsOf((x.status === 201 ? x : y).body, "prefix:po")[0]!;
  expect(rig.bankCalls.length, "one bank call").toBe(1);
  rig.sql(`UPDATE payment_order SET state = 'refused_by_bank' WHERE id = ${lit(first)} RETURNING id`); // the bank refuses it
  const third = await order();
  done(third, "createCashTransferPaymentOrder", "after the failure a third call creates a new order");
  const orders = idsOf((await call(rig, marc, "getCashTransfer", { params: { cashTransferId: transferId } })).body, "prefix:po");
  expect(orders.length, "both orders stay on record").toBe(2);
  expect(orders, "the failed order is still listed").toContain(first);
}, { bankDelayMs: 300 });
