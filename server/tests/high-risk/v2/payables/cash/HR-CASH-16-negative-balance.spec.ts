/**
 * HR-CASH-16, docs/spec/cash-forecast.md section 9, row "A negative balance read as positive":
 * "A snapshot of −€250.00 (`SignedMoney`: sign `negative`, 25000 cents) shows '−€250.00' and triggers the
 * 'under €0.00' alert." The bank port's balance gives SignedMoney once svc-cash extends it (version 1 gives Money);
 * the test hands it that shape.
 *
 * Red on the stubs: listCashAccounts answers 501 not_built.
 */
import { expect } from "vitest";
import { call, done, hr, money, objects, runAreaJobs, signInMarc } from "../kit.js";
import { cashAccount } from "./cash.js";

hr("HR-CASH-16", "cash-forecast.md", "A negative balance read as positive", ["listCashAccounts", "updateCashAccount", "listCashAlerts"], async (rig) => {
  const marc = await signInMarc(rig);
  const aurore = await cashAccount(rig, marc, "2204");
  done(await call(rig, marc, "updateCashAccount", { params: { cashAccountId: aurore }, body: { alertUnder: money(0) } }), "updateCashAccount", "alert under €0.00");
  (rig.ports.bank as unknown as { balance: () => Promise<unknown> }).balance = async () => ({ cents: 25000, currency: "EUR", sign: "negative" });
  await runAreaJobs(rig, "cash", "2026-11-17");
  const list = await call(rig, marc, "listCashAccounts");
  const balance = objects(list.body, (o) => JSON.stringify(o).includes(aurore) && o.balance !== undefined)[0]?.balance as { cents?: number; sign?: string } | undefined;
  expect(balance, "the balance is read as −€250.00").toMatchObject({ cents: 25000, sign: "negative" });
  const alerts = await call(rig, marc, "listCashAlerts", { query: { state: "open" } });
  done(alerts, "listCashAlerts", "the open alerts");
  expect(objects(alerts.body, (o) => JSON.stringify(o).includes(aurore) && typeof o.kind === "string").length, "the under-€0.00 alert is open").toBeGreaterThan(0);
});
