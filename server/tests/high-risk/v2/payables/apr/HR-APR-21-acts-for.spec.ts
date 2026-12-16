/**
 * HR-APR-21, docs/spec/approvals.md section 9: "An assistant approves for the person they act for":
 * "Léa `acts_for` Marc; Léa's approve on a task that names only Marc answers `not_allowed`."
 *
 * Red on the stubs: addActsFor answers 501 not_built.
 * Fails on a built service if: acts_for lets the assistant approve in the named person's place.
 * Positive control: Marc approves it.
 */
import { addBill, approveItem, call, done, hr, money, person, publishPolicy, readValues, refused, SEED, signInCamille, signInMarc, taskOf } from "../kit.js";

hr("HR-APR-21", "approvals.md", "An assistant approves for the person they act for", ["addActsFor", "createPolicy", "saveDraft", "publishPolicy", "listApprovals", "approveItem"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const lea = await person(rig, marc, "Léa Peeters", "member", [SEED.aurore]);
  done(await call(rig, marc, "addActsFor", { params: { personId: lea.personId }, body: { forPersonId: marc.personId } }), "addActsFor", "Léa acts for Marc");
  const { answer } = await publishPolicy(rig, marc, { entityId: SEED.aurore, subjectType: "bill", steps: [{ personIds: [marc.personId] }] });
  done(answer, "publishPolicy", "a bill policy naming only Marc");
  const billId = await addBill(rig, camille, SEED.aurore, "lea-1");
  const t = await taskOf(rig, marc, billId);
  refused(await approveItem(rig, lea, t.flowId, t.taskId), "not_allowed", "Léa approves Marc's task");
  done(await approveItem(rig, marc, t.flowId, t.taskId), "approveItem", "control: Marc approves it");
}, { fixtures: { "lea-1": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-LEA1", total: money(12000), dueOn: "2026-12-12", iban: "BE30 0000 0000 0118" }) } });
