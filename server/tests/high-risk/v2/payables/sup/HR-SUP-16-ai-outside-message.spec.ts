/**
 * HR-SUP-16, docs/spec/vendors.md section 9, row "The AI sends an outside message":
 * "No AI result can call `sendSupplierRequest`; the renewal brief route writes no mail and no notice outside."
 *
 * Red on the stubs: createContract answers 501 not_built.
 * Fails on a built service if: the brief route sends a mail or writes an outside message.
 * Positive control: the brief route answers (200 with a key, needs_ai_key without one); the contract's outside
 * messages list answers and is empty.
 */
import { expect } from "vitest";
import { call, done, hr, idOf, mailCount, money, objects, refusedOneOf, SEED, signInMarc } from "../kit.js";

hr("HR-SUP-16", "vendors.md", "The AI sends an outside message", ["createContract", "writeRenewalBrief", "listOutsideMessages"], async (rig) => {
  const marc = await signInMarc(rig);
  const created = await call(rig, marc, "createContract", { body: { entityId: SEED.aurore, supplierId: SEED.supplier.elec, name: "Electricity 2026-2028", amount: money(1310616), startsOn: "2026-01-01", endsOn: "2026-12-31" } });
  done(created, "createContract", "Marc adds a contract that ends this year");
  const contractId = idOf(created.body, "prefix:ctr", "createContract");
  const brief = await call(rig, marc, "writeRenewalBrief", { params: { contractId } });
  if (brief.status !== 200) refusedOneOf(brief, ["needs_ai_key"], "control: the renewal brief route answers");
  expect(await mailCount(rig), "the brief route sends no mail").toBe(0);
  const outside = await call(rig, marc, "listOutsideMessages", { query: { subjectType: "contract", subjectId: contractId } });
  done(outside, "listOutsideMessages", "control: the contract's outside messages");
  expect(objects(outside.body, (o) => typeof o.id === "string" && o.id !== contractId), "no outside message for the contract").toEqual([]);
});
