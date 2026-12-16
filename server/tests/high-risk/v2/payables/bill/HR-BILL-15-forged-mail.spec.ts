/**
 * HR-BILL-15, docs/spec/bill-pay.md section 9, row "A forged mail creates a payable bill":
 * "A mail from an unknown sender with the filter on 'known senders' creates no draft."
 *
 * Red on the stubs: updateBillIntake answers 501 not_built.
 * Fails on a built service if: the bills intake makes a draft from a sender it does not know while the filter is on.
 * Positive control: the same mail from Elec Benelux's known address makes one draft.
 * The mail goes to the seed's bills address of Aurore (the alias factures-aurore@, ina_aurbills1) through the mail
 * port's test delivery; the intake job reads it by address (MailPort.listByAddress) and hands it to bills-intake.
 */
import { expect } from "vitest";
import { call, count, deliverToIntake, done, hr, lit, runAreaJobs, SEED, signInMarc } from "../kit.js";

const BILLS_ADDRESS = "factures-aurore@centres-example.test"; // the seed's one bills intake address (alias route)

hr("HR-BILL-15", "bill-pay.md", "A forged mail creates a payable bill", ["updateBillIntake", "listIntakeMail"], async (rig) => {
  const marc = await signInMarc(rig);
  done(await call(rig, marc, "updateBillIntake", { body: { senderFilter: "known_senders" } }), "updateBillIntake", "Marc sets the sender filter to known senders");
  const drafts = () => count(rig, `SELECT count(*) FROM bill WHERE entity_id = ${lit(SEED.aurore)} AND stage = 'to_check'`);
  const before = drafts();
  const pdf = { fileName: "EB-5602.pdf", contentType: "application/pdf", bytes: Buffer.from("tramp-high-risk-fixture:eb-5602", "utf8") };

  await deliverToIntake(rig, { to: BILLS_ADDRESS, from: "billing@elec-benelux-payments.example", subject: "Invoice EB-5602", attachment: pdf });
  await runAreaJobs(rig, "intake", "2026-11-17"); // the mailbox job is the intake area's; it hands bills to bills-intake
  expect(drafts(), "the unknown sender makes no draft").toBe(before);

  await deliverToIntake(rig, { to: BILLS_ADDRESS, from: "billing@elec-benelux.example", subject: "Invoice EB-5602", attachment: pdf });
  await runAreaJobs(rig, "intake", "2026-11-17"); // the mailbox job is the intake area's; it hands bills to bills-intake
  expect(drafts(), "control: the known sender makes one draft").toBe(before + 1);
  done(await call(rig, marc, "listIntakeMail", { query: { purpose: "bills", entityId: SEED.aurore } }), "listIntakeMail", "control: both mails are in the intake log");
});
