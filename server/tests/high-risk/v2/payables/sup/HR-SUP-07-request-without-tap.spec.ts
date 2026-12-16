/**
 * HR-SUP-07, docs/spec/vendors.md section 9, row "A supplier email leaves without a tap":
 * "`sendSupplierRequest` without a tap token, or with a used one, answers `not_allowed` and the mail sink stays empty."
 *
 * Red on the stubs: draftSupplierRequest answers 501 not_built.
 * Fails on a built service if: a request leaves with no token, or a token works twice.
 * Positive control: the draft's token sends exactly one mail.
 */
import { expect } from "vitest";
import { call, done, hr, mailCount, objects, refused, SEED, signInMarc } from "../kit.js";

hr("HR-SUP-07", "vendors.md", "A supplier email leaves without a tap", ["draftSupplierRequest", "sendSupplierRequest"], async (rig) => {
  const marc = await signInMarc(rig);
  const draft = await call(rig, marc, "draftSupplierRequest", { params: { supplierId: SEED.supplier.delvaux }, body: { asks: ["invoice_copy"], entityId: SEED.aurore } });
  done(draft, "draftSupplierRequest", "Marc drafts a request to Delvaux");
  const token = objects(draft.body, (o) => typeof o.tapToken === "string")[0]?.tapToken as string | undefined;
  expect(token, "the draft carries its tap token").toBeDefined();
  const send = (body: Record<string, unknown>) => call(rig, marc, "sendSupplierRequest", { params: { supplierId: SEED.supplier.delvaux }, body: { draft: draft.body, ...body } });
  refused(await send({}), "not_allowed", "send with no tap token");
  expect(await mailCount(rig), "the mail sink stays empty").toBe(0);
  done(await send({ tapToken: token }), "sendSupplierRequest", "control: send with the draft's tap token");
  expect(await mailCount(rig), "control: one mail").toBe(1);
  refused(await send({ tapToken: token }), "not_allowed", "send again with the used token");
  expect(await mailCount(rig), "the used token sends nothing").toBe(1);
});
