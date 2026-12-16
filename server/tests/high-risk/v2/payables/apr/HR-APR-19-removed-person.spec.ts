/**
 * HR-APR-19, docs/spec/approvals.md section 9: "A removed person still approves":
 * "Sophie is removed after her tasks are handed to Camille; her session is refused and Camille's list shows the
 * tasks." security-roles.md deactivatePeople: person ids, handOver.
 *
 * Red on the stubs: createPolicy answers 501 not_built.
 * Fails on a built service if: a removed person's session still works, or her tasks stay hers.
 */
import { expect } from "vitest";
import { addBill, call, done, hr, money, person, publishPolicy, readValues, SEED, signInCamille, signInMarc, taskOf } from "../kit.js";

hr("HR-APR-19", "approvals.md", "A removed person still approves", ["createPolicy", "saveDraft", "publishPolicy", "listApprovals", "deactivatePeople"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const sophie = await person(rig, marc, "Sophie Lenaerts", "member", [SEED.aurore]);
  const { answer } = await publishPolicy(rig, marc, { entityId: SEED.aurore, subjectType: "bill", steps: [{ personIds: [sophie.personId] }] });
  done(answer, "publishPolicy", "a bill policy naming Sophie");
  const billId = await addBill(rig, marc, SEED.aurore, "soph-1");
  await taskOf(rig, sophie, billId);
  done(await call(rig, marc, "deactivatePeople", { body: { personIds: [sophie.personId], handOver: camille.personId } }), "deactivatePeople", "Marc removes Sophie, handing her tasks to Camille");
  const me = await call(rig, sophie, "getMe");
  expect(me.status, `Sophie's session is refused; it answered ${me.status}`).toBe(401);
  await taskOf(rig, camille, billId);
}, { fixtures: { "soph-1": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-SOP1", total: money(12000), dueOn: "2026-12-12", iban: "BE30 0000 0000 0118" }) } });
