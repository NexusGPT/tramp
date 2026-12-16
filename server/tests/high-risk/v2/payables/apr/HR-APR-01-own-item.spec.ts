/**
 * HR-APR-01, docs/spec/approvals.md section 9: "A person approves their own item (money lost)":
 * "Camille adds a bill of €1,633.46 in Aurore; Camille's approve answers `not_allowed` and no `approval` row exists."
 *
 * Red on the stubs: listApprovals answers 501 not_built.
 * Fails on a built service if: the engine's approveItem lets the item's creator approve.
 * Positive control: Marc approves the same task.
 */
import { expect } from "vitest";
import { addBill, approveItem, count, done, flowOf, flowTasks, hr, lit, money, readValues, refused, SEED, signInCamille, signInMarc } from "../kit.js";

hr("HR-APR-01", "approvals.md", "A person approves their own item (money lost)", ["listApprovals", "getApprovalFlow", "approveItem"], async (rig) => {
  const camille = await signInCamille(rig);
  const marc = await signInMarc(rig);
  const billId = await addBill(rig, camille, SEED.aurore, "own-1633");
  const flowId = await flowOf(rig, marc, billId);
  const { tasks } = await flowTasks(rig, marc, flowId);
  refused(await approveItem(rig, camille, flowId, tasks[0]!), "not_allowed", "Camille approves her own bill");
  expect(count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(billId)}`), "no approval row").toBe(0);
  done(await approveItem(rig, marc, flowId, tasks[0]!), "approveItem", "control: Marc approves step 1");
}, { fixtures: { "own-1633": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-APR01", total: money(163346), dueOn: "2026-12-12", iban: "BE30 0000 0000 0118" }) } });
