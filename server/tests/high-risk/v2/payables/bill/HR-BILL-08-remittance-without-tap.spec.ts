/**
 * HR-BILL-08, docs/spec/bill-pay.md section 9, row "A supplier mail leaves without a tap":
 * "`sendRemittance` without a tap token answers `not_allowed` and the mail sink holds zero messages."
 *
 * Red on the stubs: sendRemittance answers 501 not_built.
 * Fails on a built service if: a remittance leaves with no token, a made-up token or a used token.
 * Positive control: with the tap token of its draft, exactly one mail leaves.
 */
import { expect } from "vitest";
import { call, done, hr, mailCount, refused, signInMarc, tapToken } from "../kit.js";

const ORDER = "po_po1180000"; // the seed's Papeterie Ouest order, seen on the bank (server/seed/data/aurore-bills.ts)

hr("HR-BILL-08", "bill-pay.md", "A supplier mail leaves without a tap", ["sendRemittance", "draftOutsideMessage"], async (rig) => {
  const marc = await signInMarc(rig);
  refused(await call(rig, marc, "sendRemittance", { params: { orderId: ORDER }, body: {} }), "not_allowed", "sendRemittance with no tap token");
  refused(await call(rig, marc, "sendRemittance", { params: { orderId: ORDER }, body: { tapToken: "made-up-token-0123456789" } }), "not_allowed", "sendRemittance with a made-up token");
  expect(await mailCount(rig), "the mail sink holds zero messages").toBe(0);

  const { token } = await tapToken(rig, marc, { kind: "remittance", subjectType: "payment_order", subjectId: ORDER });
  done(await call(rig, marc, "sendRemittance", { params: { orderId: ORDER }, body: { tapToken: token } }), "sendRemittance", "control: the tapped remittance");
  expect(await mailCount(rig), "control: exactly one mail left").toBe(1);
  refused(await call(rig, marc, "sendRemittance", { params: { orderId: ORDER }, body: { tapToken: token } }), "not_allowed", "the same token a second time");
  expect(await mailCount(rig), "the used token sends nothing more").toBe(1);
});
