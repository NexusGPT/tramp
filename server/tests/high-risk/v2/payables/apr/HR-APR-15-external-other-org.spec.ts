/**
 * HR-APR-15, docs/spec/approvals.md section 9: "An outside system answers for another organisation":
 * "A developer key of organisation A answers an `external` step of organisation B: `not_found`."
 *
 * Red on the stubs: createPolicy answers 501 not_built.
 * Fails on a built service if: answerOutsideStep reads the flow without the key's organisation.
 * Positive control: organisation B's own developer key answers the step.
 */
import { addBill, call, done, flowOf, flowTasks, freshEmail, devToken, hr, money, publishPolicy, readValues, refused, SEED, signInCamille, signInMarc } from "../kit.js";

hr("HR-APR-15", "approvals.md", "An outside system answers for another organisation", ["createPolicy", "saveDraft", "publishPolicy", "listApprovals", "getApprovalFlow", "createDevApp", "createToken", "answerOutsideStep"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const { answer } = await publishPolicy(rig, marc, { entityId: SEED.aurore, subjectType: "bill", steps: [{ node: { kind: "external", system: "erp", name: "ERP check" } }, { personIds: [marc.personId] }] });
  done(answer, "publishPolicy", "organisation B (the demo group) publishes a bill policy with an external step");
  const billId = await addBill(rig, camille, SEED.aurore, "ext-1");
  const flowId = await flowOf(rig, marc, billId);
  const taskId = (await flowTasks(rig, marc, flowId)).tasks[0]!;
  const other = await rig.signUp({ email: freshEmail("org-a"), personName: "Anna Org", organisationName: "Organisation A", firstEntityName: "Organisation A" });
  const keyA = await devToken(rig, other, ["approvals:write"]);
  refused(await call(rig, null, "answerOutsideStep", { token: keyA, params: { flowId, taskId }, body: { action: "approve", note: "ok" } }), "not_found", "organisation A's key answers B's external step");
  const keyB = await devToken(rig, marc, ["approvals:write"]);
  done(await call(rig, null, "answerOutsideStep", { token: keyB, params: { flowId, taskId }, body: { action: "approve", note: "ok" } }), "answerOutsideStep", "control: B's own key answers it");
}, { fixtures: { "ext-1": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-EXT1", total: money(21000), dueOn: "2026-12-12", iban: "BE30 0000 0000 0118" }) } });
