import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DB, eur, publishPolicy, startExpensesRig } from "./expenses-rig.js";
import type { ExpRig, SignedIn } from "./expenses-rig.js";

/**
 * Bar promise 5, the cases the second read found open (plan-v2/review-svc-expenses-tests-2.md):
 * - a foreign payment under a euro line that falls BETWEEN its own cents and its euro cents, so a rule fed the raw
 *   cents answers wrongly: requirements (requirements.ts), the verdict at submission (checks.ts), the policy test;
 * - a foreign payment with NO exchange rate: a clear `no_rate` state, never judged as euros (money.ts).
 * Rate of the test's own fx store: 1 euro = 1.080000 dollars on 12 Nov 2026; no Swiss franc rate at all.
 */
const T = 240_000;
let x: ExpRig;
let lucas: SignedIn;
const usd = (cents: number) => ({ cents, currency: "USD" as const });
const chf = (cents: number) => ({ cents, currency: "CHF" as const });
type Page = { missing: string[]; verdict: string | null; movement: { amount: unknown; euro: { state: string; amount: unknown } | null } };
const receiptFrom100 = { appliesTo: "expense", kind: "requirement", sentence: "Receipt from €100", conditions: { amountFrom: eur(10000) }, effect: { require: ["receipt"] } };
const memo = { appliesTo: "expense", kind: "requirement", sentence: "Memo always", conditions: {}, effect: { require: ["memo"] } };

describe.skipIf(!DB)("bar 5 (round 4): euro lines read the euro value, and a missing rate is said", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expbarmoney3");
    lucas = await x.person("Lucas Rates", "member", [x.aurore, x.lumen, x.cobalt]);
    x.rate("USD", "2026-11-12", 1_080_000);
    x.rig.sql(`DELETE FROM fx_rate WHERE currency = 'CHF'`);
    await publishPolicy(x, x.aurore, { rules: [receiptFrom100] });
    await publishPolicy(x, x.lumen, { rules: [memo, { appliesTo: "expense", kind: "flag", sentence: "Above €180", conditions: { amountAbove: eur(18000) }, effect: {}, outcome: "out_of_policy" }] });
    await publishPolicy(x, x.cobalt, { rules: [receiptFrom100] });
  }, T);
  afterAll(async () => {
    await x?.close();
  }, T);

  const expense = (n: number, entityId: string, amount: { cents: number; currency: string }, memoText: string | null = null) =>
    x.expense(n, { movementId: x.movement(n, { entityId, date: "2026-11-12", cents: amount.cents, currency: amount.currency, counterparty: "Store" }), spender: lucas.personId, memo: memoText });
  const page = (id: string) => x.ok<Page>(lucas, "GET", `/v1/expenses/${id}`);

  it("'receipt from €100' asks no receipt for USD 105.00 (€97.22) and asks it for USD 110.00 (€101.85)", { timeout: T }, async () => {
    const below = expense(90, x.aurore, usd(10500));
    const above = expense(91, x.aurore, usd(11000));
    expect([(await page(below)).missing, (await page(above)).missing]).toEqual([[], ["receipt"]]);
  });

  it("at submission, 'above €180' does not flag USD 190.00 (€175.93) and flags USD 200.00 (€185.19)", { timeout: T }, async () => {
    const below = expense(92, x.lumen, usd(19000), "Hotel");
    const above = expense(93, x.lumen, usd(20000), "Hotel");
    const sent = await x.ok<{ submitted: string[] }>(lucas, "POST", "/v1/expenses/submit", { expenseIds: [below, above] });
    expect(sent.submitted.sort()).toEqual([below, above].sort());
    expect([(await page(below)).verdict, (await page(above)).verdict]).toEqual(["ok", "out_of_policy"]);
  });

  it("the policy test reads an expense's euro value too", { timeout: T }, async () => {
    const below = expense(94, x.lumen, usd(19000), "Hotel");
    const verdict = (await x.ok<{ verdict: string }>(x.marc, "POST", `/v1/entities/${x.lumen}/expense-policy/test`, { expenseId: below })).verdict;
    expect(verdict, "USD 190.00 is €175.93, under the line").toBe("ok");
  });

  it("a franc payment with no rate says 'no_rate', shows no euro amount, and is never judged as euros", { timeout: T }, async () => {
    const id = expense(95, x.cobalt, chf(5000));
    const p = await page(id);
    expect(p.movement.amount, "the payment keeps its francs").toEqual(chf(5000));
    expect(p.movement.euro, "no rate: a clear state, no euro amount").toEqual({ state: "no_rate", amount: null, converted: false, rateDate: null });
    expect(p.missing, "CHF 50.00 is not €50.00: with no rate the 'from €100' line holds (the careful side)").toEqual(["receipt"]);
    const body = { what: "Taxi", purpose: "Visit", whyMissing: "No ticket", signedName: "Lucas Rates" };
    const refused = await x.call(lucas, "POST", `/v1/expenses/${id}/declaration`, body);
    expect(`${refused.status} ${(refused.body as { error?: { code?: string } }).error?.code}`, "a declaration cannot be judged without a rate").toBe("403 not_allowed");
    expect(refused.text).toContain("no ECB rate");
  });
});
