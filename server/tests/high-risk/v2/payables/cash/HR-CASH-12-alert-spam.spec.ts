/**
 * HR-CASH-12, docs/spec/cash-forecast.md section 9, row "Alerts spam":
 * "Three bank reads under €10,000.00 in one day send one notice."
 *
 * Red on the stubs: listCashAccounts answers 501 not_built.
 * Fails on a built service if: each read below the line sends its own notice.
 * Positive control: the first read below the line sends exactly one.
 */
import { expect } from "vitest";
import { call, done, hr, money, objects, runAreaJobs, signInMarc } from "../kit.js";
import { cashAccount } from "./cash.js";

hr("HR-CASH-12", "cash-forecast.md", "Alerts spam", ["listCashAccounts", "updateCashAccount", "listNotices"], async (rig) => {
  const marc = await signInMarc(rig);
  const aurore = await cashAccount(rig, marc, "2204");
  done(await call(rig, marc, "updateCashAccount", { params: { cashAccountId: aurore }, body: { alertUnder: money(1000000000) } }), "updateCashAccount", "alert under a line every balance is below");
  rig.ports.bank.balance = async () => ({ cents: 812300, currency: "EUR" });
  const cashNotices = async () => {
    const n = await call(rig, marc, "listNotices");
    done(n, "listNotices", "Marc's notices");
    return objects(n.body, (o) => typeof o.id === "string" && JSON.stringify(o).includes(aurore)).length;
  };
  await runAreaJobs(rig, "cash", "2026-11-17");
  expect(await cashNotices(), "control: the first read below the line sends one notice").toBe(1);
  await runAreaJobs(rig, "cash", "2026-11-17");
  await runAreaJobs(rig, "cash", "2026-11-17");
  expect(await cashNotices(), "three reads in one day: still one notice").toBe(1);
});
