import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readValues } from "../../high-risk/rig.js";
import { DB, eur, fixtureFile, publishPolicy, startExpensesRig } from "./expenses-rig.js";
import type { ExpRig, SignedIn } from "./expenses-rig.js";

/**
 * Bar promise 5, the cases the first read found open: each line of a rule at the cent (below, above, a limit's most),
 * a payment in another currency kept in it (the page, the receipt's check, the repayment), the bank's original amount
 * on the page, and a converted value marked converted with its ECB rate date (svc-entities' fx port).
 */
const T = 240_000;
let x: ExpRig;
let lucas: SignedIn;
const usd = (cents: number) => ({ cents, currency: "USD" as const });
type Move = { amount: { cents: number; currency: string }; original: { cents: number; currency: string } | null; euro: { state: string; amount: { cents: number; currency: string } | null; converted: boolean; rateDate: string | null } | null };
type Page = { movement: Move; missing: string[]; check?: unknown };
const flagRule = (conditions: Record<string, unknown>) => ({ appliesTo: "expense", kind: "flag", sentence: "Over the line", conditions, effect: {}, outcome: "out_of_policy" });

describe.skipIf(!DB)("bar 5 (round 3): lines at the cent, currencies kept, converted values marked", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expbarmoney2", { fixtures: { "usd-50": readValues({ supplier: "NYC Diner", total: usd(5000), date: "2026-11-12" }) } });
    lucas = await x.person("Lucas Cents", "member", [x.aurore, x.cobalt]);
    // 1 euro = 1.080000 dollars on 12 Nov 2026 (a made-up rate of the test's own fx store)
    x.rate("USD", "2026-11-12", 1_080_000);
  }, T);
  afterAll(async () => {
    await x?.close();
  }, T);

  const testPolicy = async (entityId: string, cents: number) =>
    (await x.ok<{ verdict: string }>(x.marc, "POST", `/v1/entities/${entityId}/expense-policy/test`, { sample: { amount: eur(cents), counterparty: "Hôtel Central", last4: null } })).verdict;

  it("'below €100.00' holds at €99.99 and not at €100.00", { timeout: T }, async () => {
    await publishPolicy(x, x.cobalt, { rules: [{ appliesTo: "expense", kind: "requirement", sentence: "Memo below €100", conditions: { amountBelow: eur(10000) }, effect: { require: ["memo"] } }] });
    const at = (n: number, cents: number) => x.expense(n, { movementId: x.movement(n, { entityId: x.cobalt, date: "2026-11-10", cents, counterparty: "Shop" }), spender: lucas.personId });
    const missing = async (id: string) => (await x.ok<Page>(lucas, "GET", `/v1/expenses/${id}`)).missing;
    expect([await missing(at(60, 9999)), await missing(at(61, 10000))]).toEqual([["memo"], []]);
  });

  it("'above €180.00' does not flag €180.00 and flags €180.01", { timeout: T }, async () => {
    await x.ok(x.marc, "PUT", `/v1/entities/${x.lumen}/expense-policy/draft`, { rules: [flagRule({ amountAbove: eur(18000) })], text: null, notes: null });
    expect([await testPolicy(x.lumen, 18000), await testPolicy(x.lumen, 18001)]).toEqual(["ok", "out_of_policy"]);
  });

  it("a limit of at most €180.00 a night keeps €180.00 and flags €180.01", { timeout: T }, async () => {
    const limit = { appliesTo: "expense", kind: "limit", sentence: "Hotel: at most €180 a night", conditions: { category: "hotel" }, effect: { maxPerNight: eur(18000) }, outcome: "out_of_policy" };
    await x.ok(x.marc, "PUT", `/v1/entities/${x.aurore}/expense-policy/draft`, { rules: [limit], text: null, notes: null });
    expect([await testPolicy(x.aurore, 18000), await testPolicy(x.aurore, 18001)]).toEqual(["ok", "out_of_policy"]);
  });

  it("a payment of a dollar account stays in dollars, and its euro value says it is converted", { timeout: T }, async () => {
    const id = x.expense(62, { movementId: x.movement(62, { entityId: x.aurore, date: "2026-11-12", cents: 5400, currency: "USD", counterparty: "Diner" }), spender: lucas.personId });
    const page = await x.ok<Page>(lucas, "GET", `/v1/expenses/${id}`);
    expect(page.movement.amount, "the payment keeps its currency").toEqual(usd(5400));
    expect(page.movement.euro, "USD 54.00 at 1.08 a euro is €50.00, marked converted with its rate date").toEqual({ state: "converted", amount: eur(5000), converted: true, rateDate: "2026-11-12" });
    const listed = await x.ok<{ items: Array<{ id: string; movement: Move }> }>(lucas, "GET", "/v1/expenses?mine=true");
    expect(listed.items.find((i) => i.id === id)?.movement.amount, "the list too").toEqual(usd(5400));
  });

  it("a card payment abroad shows the bank's original amount beside the euros", { timeout: T }, async () => {
    const id = x.expense(63, { movementId: x.movement(63, { entityId: x.aurore, date: "2026-11-12", cents: 4612, counterparty: "NYC Diner", original: usd(5000) }), spender: lucas.personId });
    const page = await x.ok<Page>(lucas, "GET", `/v1/expenses/${id}`);
    expect([page.movement.amount, page.movement.original, page.movement.euro]).toEqual([eur(4612), usd(5000), null]);
  });

  it("a USD 50.00 receipt is checked against a USD 50.00 payment, and not against a €50.00 one", { timeout: T }, async () => {
    const usdPay = x.expense(64, { movementId: x.movement(64, { entityId: x.cobalt, date: "2026-11-12", cents: 5000, currency: "USD", counterparty: "NYC Diner" }), spender: lucas.personId });
    const eurPay = x.expense(65, { movementId: x.movement(65, { entityId: x.aurore, date: "2026-11-12", cents: 5000, counterparty: "NYC Diner" }), spender: lucas.personId });
    const label = async (id: string) => (await x.ok<{ check: { label: string } }>(lucas, "POST", `/v1/expenses/${id}/receipts`, { file: fixtureFile("usd-50") }, 201)).check.label;
    expect([await label(usdPay), await label(eurPay)]).toEqual(["Checked", "Not checked"]);
  });

  it("a dollar repayment is closed by dollars only: euros with the reference do not count", { timeout: T }, async () => {
    const mv = x.movement(66, { entityId: x.aurore, date: "2026-11-05", cents: 4000, currency: "USD", counterparty: "Store" });
    const id = x.expense(66, { movementId: mv, spender: lucas.personId, state: "submitted", memo: "Item" });
    const asked = await x.ok<{ repayment: { id: string; structuredReference: string; amount: { currency: string } } }>(x.marc, "POST", `/v1/expenses/${id}/reject`, { kind: "repayment", reason: "Personal", amount: usd(4000) });
    expect(asked.repayment.amount.currency).toBe("USD");
    x.movement(67, { entityId: x.aurore, date: "2026-11-16", cents: 4000, counterparty: "Lucas Cents", reference: asked.repayment.structuredReference, direction: "in" });
    await x.jobs("2026-11-16");
    expect(x.one(`SELECT state FROM repayment WHERE id = '${asked.repayment.id}'`), "€40.00 never pays USD 40.00").toBe("awaiting_payment");
    const paid = x.movement(68, { entityId: x.aurore, date: "2026-11-17", cents: 4000, currency: "USD", counterparty: "Lucas Cents", reference: asked.repayment.structuredReference, direction: "in" });
    await x.jobs("2026-11-17");
    expect(x.rig.sql(`SELECT state, movement_ids::text FROM repayment WHERE id = '${asked.repayment.id}'`)[0], "control: USD 40.00 pays it").toEqual(["repaid", `{${paid}}`]);
  });

  it("a declaration on a dollar payment is judged by its converted euro value", { timeout: T }, async () => {
    const within = x.expense(69, { movementId: x.movement(69, { entityId: x.aurore, date: "2026-11-12", cents: 8000, currency: "USD", counterparty: "Taxi" }), spender: lucas.personId });
    const over = x.expense(70, { movementId: x.movement(70, { entityId: x.aurore, date: "2026-11-12", cents: 8200, currency: "USD", counterparty: "Taxi" }), spender: lucas.personId });
    const body = { what: "Taxi", purpose: "Visit", whyMissing: "No ticket", signedName: "Lucas Cents" };
    const refused = await x.call(lucas, "POST", `/v1/expenses/${over}/declaration`, body);
    expect(`${refused.status} ${(refused.body as { error?: { code?: string } }).error?.code}`, "USD 82.00 is €75.93").toBe("403 not_allowed");
    expect(refused.text, "the refusal shows the dollars and the converted euros").toContain("USD 82.00 (€75.93 converted");
    await x.ok(lucas, "POST", `/v1/expenses/${within}/declaration`, body);
  });
});
