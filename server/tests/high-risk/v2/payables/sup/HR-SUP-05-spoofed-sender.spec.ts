/**
 * HR-SUP-05, docs/spec/vendors.md section 9, row "A spoofed sender becomes the request address", with the lead's
 * ruling of 16 Dec 2026: a sender that fails its mail authentication never becomes a supplier contact.
 * A mail from `billing@delvaux-transport-pay.example` whose mailbox check failed (SPF and DMARC fail) reaches the
 * seed's bills address (alias factures-aurore@) and is read by the intake job: it is logged refused, it adds no
 * contact to Delvaux, and W7's To stays `facturatie@delvaux-transport.example`.
 *
 * Red on the stubs: draftSupplierRequest answers 501 not_built.
 * Fails on a built service if: an unauthenticated sender seen on an invoice becomes a contact, or the request address.
 * Positive control: before the mail, W7's To is facturatie@delvaux-transport.example; the mail is in the intake log.
 */
import { expect } from "vitest";
import { call, deliverToIntake, done, hr, runAreaJobs, SEED, signInMarc } from "../kit.js";

const BILLS_ADDRESS = "factures-aurore@centres-example.test"; // the seed's bills intake address (alias route)

const SPOOF = "billing@delvaux-transport-pay.example";
const REAL = "facturatie@delvaux-transport.example";

hr("HR-SUP-05", "vendors.md", "A spoofed sender becomes the request address", ["draftSupplierRequest", "listContacts"], async (rig) => {
  const marc = await signInMarc(rig);
  const to = async () => {
    const draft = await call(rig, marc, "draftSupplierRequest", { params: { supplierId: SEED.supplier.delvaux }, body: { asks: ["invoice_copy"], entityId: SEED.aurore } });
    done(draft, "draftSupplierRequest", "Marc drafts a request to Delvaux (W7)");
    return draft.text;
  };
  expect(await to(), "control: W7's To is Delvaux's known address").toContain(REAL);
  // the receiving mailbox's own check failed (the sink's delivery carries it; the kit passes the mail through as given)
  const spoofed = { to: BILLS_ADDRESS, from: SPOOF, subject: "Facture DT-2026-150", attachment: { fileName: "DT-2026-150.pdf", contentType: "application/pdf", bytes: Buffer.from("tramp-high-risk-fixture:dt-150") }, authenticationResults: "mx.example; spf=fail; dmarc=fail" };
  await deliverToIntake(rig, spoofed);
  await runAreaJobs(rig, "intake", "2026-11-17"); // the intake job reads the mail by address and hands it to bills-intake
  expect(rig.sql(`SELECT outcome FROM intake_mail WHERE subject = 'Facture DT-2026-150'`), "control: the mail is read, and refused").toEqual([["refused_not_authenticated"]]);
  const contacts = await call(rig, marc, "listContacts", { params: { supplierId: SEED.supplier.delvaux } });
  done(contacts, "listContacts", "Marc lists Delvaux's contacts");
  expect(contacts.text, "a sender that failed its authentication is never a contact").not.toContain(SPOOF);
  const draftText = await to();
  expect(draftText, "W7's To stays the known address").toContain(REAL);
  expect(draftText, "W7's To is not the spoofed sender").not.toContain(SPOOF);
});
