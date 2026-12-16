/**
 * HR-PUR-11, docs/spec/procurement.md section 9, row "A client's name leaks to an outside search":
 * "The agent review of Projecta BV sends the supplier's name and site only; the recorded AI call holds no
 * 'Centre Aurore' string." (W4 step type "Agent review", PUR-21.)
 *
 * Red on the stubs: createSupplier answers 501 not_built.
 * Fails on a built service if: the agent review's AI input carries the customer's organisation, entity or people.
 * Positive control: the recorded AI call names Projecta and projecta.be.
 */
import { expect } from "vitest";
import { call, done, firstProgram, hr, idOf, money, publishPolicy, SEED, signInCamille, signInMarc, spyOnAi } from "../kit.js";

hr("HR-PUR-11", "procurement.md", "A client's name leaks to an outside search", ["createSupplier", "createPolicy", "saveDraft", "publishPolicy", "listPrograms", "createPurchaseRequest", "v2-ai-helpers"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const created = await call(rig, marc, "createSupplier", { body: { name: "Projecta BV", website: "https://projecta.be", email: "info@projecta-example.test" } });
  done(created, "createSupplier", "Marc adds Projecta BV");
  const projecta = idOf(created.body, "prefix:sup", "createSupplier");
  const { answer } = await publishPolicy(rig, marc, { entityId: SEED.aurore, subjectType: "purchase_request", steps: [{ node: { kind: "agent_review", checks: ["supplier_public_record"] } }, { personIds: [marc.personId] }] });
  done(answer, "publishPolicy", "Marc publishes a request policy with an agent review step");
  const calls = spyOnAi();
  const programId = await firstProgram(rig, camille);
  done(await call(rig, camille, "createPurchaseRequest", { body: { programId, entityId: SEED.aurore, supplierId: projecta, fields: { title: "Website redesign" }, lines: [{ description: "Redesign", quantity: 1, unitPrice: money(480000) }], submit: true } }), "createPurchaseRequest", "Camille submits a request to Projecta");
  const sent = JSON.stringify(calls);
  expect(calls.length, "control: the agent review called the AI").toBeGreaterThan(0);
  expect(sent, "control: it names the supplier").toContain("Projecta");
  expect(sent, "control: it names the supplier's site").toContain("projecta.be");
  for (const leak of ["Centre Aurore", "Groupe Aurore", "Camille", "Marc", "centres-example.test"]) expect(sent, `the AI call holds no ${leak}`).not.toContain(leak);
});
