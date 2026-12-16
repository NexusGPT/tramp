/**
 * HR-CASH-09, docs/spec/cash-forecast.md section 9, row "A wrong forecast hides a shortfall":
 * "Aurore at €18,420.55 with a €12,800.00 repeat on 25 Nov and floor €10,000.00 must show week 2 closing €5,620.55
 * and one open `forecast_under_floor` alert." The test reads Aurore's balance B from the service and sets the floor
 * one cent above B − €12,800.00, so the boundary holds on any seed balance.
 *
 * Red on the stubs: listCashAccounts answers 501 not_built.
 */
import { expect } from "vitest";
import { call, done, hr, money, objects, SEED, signInMarc } from "../kit.js";
import { cashAccount } from "./cash.js";

hr("HR-CASH-09", "cash-forecast.md", "A wrong forecast hides a shortfall", ["listCashAccounts", "updateCashAccount", "addCashInput", "refreshCashForecast", "getCashForecast", "listCashAlerts"], async (rig) => {
  const marc = await signInMarc(rig);
  const aurore = await cashAccount(rig, marc, "2204");
  const accounts = await call(rig, marc, "listCashAccounts");
  const row = objects(accounts.body, (o) => JSON.stringify(o).includes(aurore) && typeof (o.balance as { cents?: unknown })?.cents === "number")[0];
  const B = (row!.balance as { cents: number }).cents;
  const closing = B - 1280000;
  done(await call(rig, marc, "updateCashAccount", { params: { cashAccountId: aurore }, body: { floor: money(closing + 1) } }), "updateCashAccount", "the floor sits one cent above the expected closing");
  done(await call(rig, marc, "addCashInput", { body: { entityId: SEED.aurore, cashAccountId: aurore, direction: "out", amount: money(1280000), date: "2026-11-25", repeat: "monthly", name: "Rent" } }), "addCashInput", "a €12,800.00 monthly repeat from 25 Nov");
  done(await call(rig, marc, "refreshCashForecast", { body: { scope: SEED.aurore } }), "refreshCashForecast", "refresh Aurore's forecast");
  const forecast = await call(rig, marc, "getCashForecast", { query: { scope: SEED.aurore } });
  const week2 = objects(forecast.body, (o) => o.weekStart === "2026-11-23" || o.week === 2)[0];
  expect((week2?.closing as { cents?: number } | undefined)?.cents, "week 2 closes at B − €12,800.00").toBe(closing);
  const alerts = await call(rig, marc, "listCashAlerts", { query: { state: "open" } });
  expect(objects(alerts.body, (o) => o.kind === "forecast_under_floor").length, "one open forecast_under_floor alert").toBe(1);
});
