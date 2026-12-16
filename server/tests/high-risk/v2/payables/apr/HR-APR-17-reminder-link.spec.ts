/**
 * HR-APR-17, docs/spec/approvals.md section 9: "A reminder link opens an approval without sign-in":
 * "The reminder email's link opens the sign-in screen when no session exists; no approval is written by following
 * it." notifications.md openNoticeLink: through sign-in when no session; never acts.
 *
 * Red on the stubs: createPolicy answers 501 not_built.
 * Fails on a built service if: the link acts, or opens the item without a session.
 * Positive control: the reminder reaches Camille's notices with its link.
 */
import { expect } from "vitest";
import { addBill, call, count, done, hr, lit, money, publishPolicy, readValues, SEED, signInCamille, signInMarc, taskOf } from "../kit.js";

hr("HR-APR-17", "approvals.md", "A reminder link opens an approval without sign-in", ["createPolicy", "saveDraft", "publishPolicy", "listApprovals", "remindApprovers", "listNotices"], async (rig) => {
  const marc = await signInMarc(rig);
  const camille = await signInCamille(rig);
  const { answer } = await publishPolicy(rig, marc, { entityId: SEED.aurore, subjectType: "bill", steps: [{ personIds: [camille.personId] }] });
  done(answer, "publishPolicy", "a bill policy naming Camille");
  const billId = await addBill(rig, marc, SEED.aurore, "rem-1");
  const t = await taskOf(rig, camille, billId);
  done(await call(rig, marc, "remindApprovers", { params: { flowId: t.flowId }, body: { taskId: t.taskId } }), "remindApprovers", "Marc sends a reminder");
  const notices = await call(rig, camille, "listNotices");
  done(notices, "listNotices", "control: Camille's notices");
  const m = /\/v1\/links\/([A-Za-z0-9._~-]{8,})/.exec(notices.text);
  expect(m, "control: the reminder carries its link").not.toBeNull();
  const opened = await rig.app.inject({ method: "GET", url: `/v1/links/${m![1]}` });
  const where = String(opened.headers.location ?? "");
  expect(opened.statusCode === 401 || (opened.statusCode >= 300 && opened.statusCode < 400 && /sign-?in/i.test(where)), `with no session the link goes to sign-in; it answered ${opened.statusCode} ${where} ${opened.body.slice(0, 150)}`).toBe(true);
  expect(count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(billId)}`), "no approval was written").toBe(0);
}, { fixtures: { "rem-1": readValues({ supplier: "Papeterie Ouest", invoiceNumber: "PO-REM1", total: money(12000), dueOn: "2026-12-12", iban: "BE30 0000 0000 0118" }) } });
