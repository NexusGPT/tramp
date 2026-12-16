/**
 * HR-APR-05, docs/spec/approvals.md section 9: "Removing the last other approver lets the creator approve alone":
 * "With Marc and Camille only, and Marc's own €700.00 bill waiting, Marc removes Camille: `conflict`, Camille stays
 * active, the bill stays `to_approve`." Section 6: removing a person calls the engine; `conflict` when an item would
 * be left with no approver but its creator.
 *
 * Red on the stubs: listApprovals answers 501 not_built (the remove itself is version 1's and answers 200 today).
 */
import { expect } from "vitest";
import { addBill, call, done, freshEmail, getBill, hr, money, readValues, refused, taskOf } from "../kit.js";

hr("HR-APR-05", "approvals.md", "Removing the last other approver lets the creator approve alone", ["listApprovals", "removePerson", "v2-approvals"], async (rig) => {
  const marc = await rig.signUp({ email: freshEmail("marc-duo"), personName: "Marc Duo", organisationName: "Duo Conseil", firstEntityName: "Duo Conseil" });
  const entityId = marc.me.entitiesInScope[0]!.id;
  const camille = await rig.invite(marc, { name: "Camille Duo", email: freshEmail("camille-duo"), access: { role: "member", scope: { kind: "entities", entityIds: [entityId] } } });
  const billId = await addBill(rig, marc, entityId, "duo-70000");
  await taskOf(rig, camille, billId); // control: Camille holds the waiting task
  refused(await call(rig, marc, "removePerson", { params: { personId: camille.personId } }), "conflict", "Marc removes Camille, his only other approver");
  done(await call(rig, camille, "getMe"), "getMe", "Camille stays active");
  expect((await getBill(rig, marc, billId)).stage, "the bill stays to_approve").toBe("to_approve");
}, { fixtures: { "duo-70000": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "DUO-700", total: money(70000), dueOn: "2026-12-12", iban: "BE30 0000 0000 0118" }) } });
