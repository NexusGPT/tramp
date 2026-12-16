import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReadValues } from "@tramp/contracts";
import { readValues } from "../../high-risk/rig.js";
import { DB, eur, fixtureFile, publishPolicy, startExpensesRig } from "./expenses-rig.js";
import type { ExpRig, SignedIn } from "./expenses-rig.js";

/**
 * Bar promise 5 (plan-v2/batch-c-brief.md; CORE-SEAMS-V2 "A read amount keeps its currency"): an amount keeps its
 * currency, two currencies are never compared or added, and cents are exact (€75.01 is not €75.00).
 * The three foreign-receipt cases WAIT ON contracts: ReadValues.total is euros only on master (contracts/src/stores.ts),
 * so a reader cannot hand a dollar total yet (CORE-SEAMS-V2 round 3 "A read amount keeps its currency"). They run the
 * day the contract takes every listed currency, and stay out of the green count until then.
 */
const FOREIGN_READ = ReadValues.safeParse({ supplier: null, invoiceNumber: null, total: { cents: 1, currency: "USD" }, vat: null, date: null, dueOn: null, reference: null, iban: null, confidence: { supplier: 1, total: 1, date: 1, reference: 1 } }).success;
const WAITS = "waits on contracts: ReadValues.total in another currency";
const T = 240_000;
let x: ExpRig;
let lucas: SignedIn;
const usd = (cents: number) => ({ cents, currency: "USD" as const });
/** A reader fixture with a dollar total (typed as the contract will be: the euro-only type of today does not allow it). */
const usdRead = (supplier: string, cents: number) => ({ ...readValues({ supplier, total: eur(cents), date: "2026-11-12" }), total: usd(cents) }) as unknown as ReturnType<typeof readValues>;
type Check = { label: string; amount: { receipt: { cents: number; currency: string } | null; payment: { cents: number; currency: string } } | null };

describe.skipIf(!DB)("bar 5: money", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expbarmoney", {
      fixtures: {
        "usd-same-cents": usdRead("Book Store", 8640),
        "usd-original": usdRead("NYC Diner", 5000),
        "usd-drop": usdRead("Book Store", 2222),
      },
    });
    lucas = await x.person("Lucas Money", "member", [x.aurore]);
  }, T);
  afterAll(async () => {
    await x?.close();
  }, T);

  it.skipIf(!FOREIGN_READ)(`a USD 86.40 receipt on a €86.40 payment is 'Not checked' and keeps its dollars (${WAITS})`, { timeout: T }, async () => {
    const id = x.expense(30, { movementId: x.movement(30, { entityId: x.aurore, date: "2026-11-12", cents: 8640, counterparty: "Book Store" }), spender: lucas.personId });
    const a = await x.ok<{ check: Check }>(lucas, "POST", `/v1/expenses/${id}/receipts`, { file: fixtureFile("usd-same-cents") }, 201);
    expect(a.check.label, "the same cents in another currency are not the same amount").toBe("Not checked");
    expect(a.check.amount, "both amounts keep their currency").toEqual({ receipt: usd(8640), payment: eur(8640) });
  });

  it.skipIf(!FOREIGN_READ)(`a USD 50.00 receipt equals a card payment only through the bank's original USD 50.00 (${WAITS})`, { timeout: T }, async () => {
    const mv = x.movement(31, { entityId: x.aurore, date: "2026-11-12", cents: 4612, counterparty: "NYC Diner", original: usd(5000) });
    const id = x.expense(31, { movementId: mv, spender: lucas.personId });
    const a = await x.ok<{ check: Check }>(lucas, "POST", `/v1/expenses/${id}/receipts`, { file: fixtureFile("usd-original") }, 201);
    expect(a.check.label, "the original amount in the same currency, to the cent").toBe("Checked");
  });

  it.skipIf(!FOREIGN_READ)(`a dropped USD receipt never matches a euro payment of the same cents (${WAITS})`, { timeout: T }, async () => {
    const mv = x.movement(32, { entityId: x.aurore, date: "2026-11-12", cents: 2222, counterparty: "Book Store" });
    x.expense(32, { movementId: mv, spender: lucas.personId });
    const up = await x.ok<{ items: Array<{ expenseId: string | null }> }>(lucas, "POST", "/v1/expenses/missing/upload", { files: [fixtureFile("usd-drop")] }, 201);
    expect(up.items[0]?.expenseId, "no match across currencies").toBeNull();
    expect(Number(x.one(`SELECT count(*) FROM pair WHERE movement_id = '${mv}'`))).toBe(0);
  });

  it("a declaration of €75.01 is refused; €75.00 is the limit itself", { timeout: T }, async () => {
    const over = x.expense(33, { movementId: x.movement(33, { entityId: x.aurore, date: "2026-11-08", cents: 7501, counterparty: "Taxi" }), spender: lucas.personId });
    const at = x.expense(34, { movementId: x.movement(34, { entityId: x.aurore, date: "2026-11-08", cents: 7500, counterparty: "Taxi" }), spender: lucas.personId });
    const body = { what: "Taxi", purpose: "Visit", whyMissing: "No ticket", signedName: "Lucas Money" };
    const refused = await x.call(lucas, "POST", `/v1/expenses/${over}/declaration`, body);
    expect(`${refused.status} ${(refused.body as { error?: { code?: string } }).error?.code}`).toBe("403 not_allowed");
    expect(refused.text, "the refusal names both amounts").toContain("€75.01");
    await x.ok(lucas, "POST", `/v1/expenses/${at}/declaration`, body);
    expect(Number(x.one(`SELECT count(*) FROM declaration WHERE expense_id IN ('${over}', '${at}')`))).toBe(1);
  });

  it("a repayment one cent above the expense is refused; the whole amount is taken", { timeout: T }, async () => {
    const id = x.expense(35, { movementId: x.movement(35, { entityId: x.aurore, date: "2026-11-05", cents: 4000, counterparty: "Bol.com" }), spender: lucas.personId, state: "submitted", memo: "Item" });
    const over = await x.call(x.marc, "POST", `/v1/expenses/${id}/reject`, { kind: "repayment", reason: "Personal", amount: eur(4001) });
    expect(`${over.status} ${(over.body as { error?: { code?: string } }).error?.code}`).toBe("400 invalid");
    const foreign = await x.call(x.marc, "POST", `/v1/expenses/${id}/reject`, { kind: "repayment", reason: "Personal", amount: usd(4000) });
    expect(`${foreign.status} ${(foreign.body as { error?: { code?: string } }).error?.code}`, "a repayment of a euro payment is in euros").toBe("400 invalid");
    expect(Number(x.one(`SELECT count(*) FROM repayment WHERE origin_id = (SELECT movement_id FROM expense WHERE id = '${id}')`))).toBe(0);
    const ok = await x.ok<{ repayment: { amount: { cents: number; currency: string } } }>(x.marc, "POST", `/v1/expenses/${id}/reject`, { kind: "repayment", reason: "Personal", amount: eur(4000) });
    expect(ok.repayment.amount).toEqual(eur(4000));
  });

  it("a requirement 'from €25.00' asks no receipt at €24.99 and asks it at €25.00", { timeout: T }, async () => {
    await publishPolicy(x, x.lumen, { rules: [{ appliesTo: "expense", kind: "requirement", sentence: "Receipt from €25", conditions: { amountFrom: eur(2500) }, effect: { require: ["receipt"] } }] });
    const member = await x.person("Lucas Lumen", "member", [x.lumen]);
    const below = x.expense(36, { movementId: x.movement(36, { entityId: x.lumen, date: "2026-11-10", cents: 2499, counterparty: "Lunch" }), spender: member.personId });
    const at = x.expense(37, { movementId: x.movement(37, { entityId: x.lumen, date: "2026-11-10", cents: 2500, counterparty: "Lunch" }), spender: member.personId });
    const missing = async (id: string) => (await x.ok<{ missing: string[] }>(member, "GET", `/v1/expenses/${id}`)).missing;
    expect([await missing(below), await missing(at)]).toEqual([[], ["receipt"]]);
  });
});
