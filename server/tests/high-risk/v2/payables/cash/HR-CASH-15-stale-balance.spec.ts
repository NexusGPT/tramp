/**
 * HR-CASH-15, docs/spec/cash-forecast.md section 9, row "A stale balance shown as fresh":
 * "A balance read 2026-11-14T09:00 shows 'read 3 days ago' on 17 Nov, and its alert notice says so."
 *
 * Red on the stubs: listCashAccounts answers 501 not_built.
 * Fails on a built service if: an old read is shown without its age, or as read today.
 */
import { expect } from "vitest";
import { call, done, hr, money, movableClock, runAreaJobs, signInMarc } from "../kit.js";
import { cashAccount } from "./cash.js";

const time = movableClock("2026-11-14");

hr("HR-CASH-15", "cash-forecast.md", "A stale balance shown as fresh", ["listCashAccounts", "updateCashAccount", "listNotices"], async (rig) => {
  const marc = await signInMarc(rig);
  const aurore = await cashAccount(rig, marc, "2204");
  done(await call(rig, marc, "updateCashAccount", { params: { cashAccountId: aurore }, body: { alertUnder: money(1000000000) } }), "updateCashAccount", "an alert line every balance is below");
  await runAreaJobs(rig, "cash", "2026-11-14"); // the last read
  time.set("2026-11-17");
  rig.ports.bank.balance = async () => null; // the bank says nothing on 17 Nov
  await runAreaJobs(rig, "cash", "2026-11-17");
  const list = await call(rig, marc, "listCashAccounts");
  expect(list.text, "the balance carries its read date").toContain("2026-11-14");
  expect(list.text, "and is not shown as read today").not.toMatch(/"(readAt|balanceReadAt|read_at)"\s*:\s*"2026-11-17/);
  const notices = await call(rig, marc, "listNotices");
  done(notices, "listNotices", "Marc's notices");
  expect(notices.text, "the alert notice says the read is 3 days old").toMatch(/3 days/);
}, { clock: time.clock });
