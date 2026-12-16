import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DB, eur, publishPolicy, startExpensesRig } from "./expenses-rig.js";
import type { ExpRig } from "./expenses-rig.js";

type Expense = { id: string; state: string; verdict: string | null; checks: Array<{ verdict: string; reason: string; passage: { number: string; text: string } | null }> };
const T = 180_000;
let x: ExpRig;

describe.skipIf(!DB)("expenses: review, approval, repayment and the policy verdict", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expreview");
  }, 240_000);
  afterAll(async () => {
    await x?.close();
  }, 240_000);

  it("EXP-36 approving a group of 3 writes 3 approvals", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Group", "member", [x.aurore]);
    const ids = [1, 2, 3].map((n) => x.expense(40 + n, { movementId: x.movement(40 + n, { entityId: x.aurore, date: "2026-11-10", cents: 1000 * n, counterparty: "Train" }), spender: lucas.personId, state: "submitted", memo: "Trip" }));
    const left = x.expense(44, { movementId: x.movement(44, { entityId: x.aurore, date: "2026-11-10", cents: 999, counterparty: "Train" }), spender: lucas.personId, state: "submitted", memo: "Trip" });
    const res = await x.ok<{ items: Array<{ expenseId: string; outcome: string }> }>(x.marc, "POST", "/v1/expenses/approve", { expenseIds: ids });
    expect(res.items.map((i) => i.outcome), "each row answers").toEqual(["approved", "approved", "approved"]);
    const list = ids.map((i) => `'${i}'`).join(",");
    expect(x.one(`SELECT count(*) FROM event_log WHERE action = 'approveExpenses' AND record_id IN (${list})`), "three approvals are written").toBe("3");
    expect(x.one(`SELECT count(*) FROM expense WHERE state = 'approved' AND id IN (${list})`)).toBe("3");
    expect(x.one(`SELECT state FROM expense WHERE id = '${left}'`), "control: the expense outside the group waits").toBe("submitted");
  });

  it("EXP-37 an incoming €40.00 with the reference closes the €40.00 repayment", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Repays", "member", [x.aurore]);
    const mv = x.movement(45, { entityId: x.aurore, date: "2026-11-05", cents: 4000, counterparty: "Bol.com" });
    const id = x.expense(45, { movementId: mv, spender: lucas.personId, state: "submitted", memo: "Headphones" });
    const asked = await x.ok<{ repayment: { id: string; structuredReference: string; toIban: string } }>(x.marc, "POST", `/v1/expenses/${id}/reject`, { kind: "repayment", reason: "A personal purchase", amount: eur(4000) });
    const ref = asked.repayment.structuredReference;
    expect(ref, "a Belgian structured reference").toMatch(/^\+\+\+\d{3}\/\d{4}\/\d{5}\+\+\+$/);
    x.movement(46, { entityId: x.aurore, date: "2026-11-16", cents: 4000, counterparty: "Lucas Repays", reference: "+++999/9999/99999+++", direction: "in" });
    await x.jobs("2026-11-16");
    expect(x.one(`SELECT state FROM repayment WHERE id = '${asked.repayment.id}'`), "control: another reference leaves it waiting").toBe("awaiting_payment");
    const paid = x.movement(47, { entityId: x.aurore, date: "2026-11-17", cents: 4000, counterparty: "Lucas Repays", reference: ref, direction: "in" });
    await x.jobs("2026-11-17");
    expect(x.rig.sql(`SELECT state, movement_ids::text FROM repayment WHERE id = '${asked.repayment.id}'`)[0], "the repayment is closed by its movement").toEqual(["repaid", `{${paid}}`]);
    expect(x.one(`SELECT state FROM expense WHERE id = '${id}'`), "the expense is closed").toBe("closed");
  });

  it("EXP-40 an employee is never the approver of their own expense", { timeout: T }, async () => {
    const ines = await x.person("Inès Lead", "finance_lead");
    const own = x.expense(48, { movementId: x.movement(48, { entityId: x.aurore, date: "2026-11-13", cents: 5200, counterparty: "Taxis Verts" }), spender: ines.personId, state: "submitted", memo: "Taxi" });
    const single = await x.call(ines, "POST", `/v1/expenses/${own}/approve`, { warningsShown: [] });
    expect(single.status, single.text).toBe(403);
    const bulk = await x.ok<{ items: Array<{ expenseId: string; outcome: string }> }>(ines, "POST", "/v1/expenses/approve", { expenseIds: [own] });
    expect(bulk.items[0]?.outcome, "the bulk approval refuses the own row").toBe("refused");
    expect(x.one(`SELECT state FROM expense WHERE id = '${own}'`), "still waiting").toBe("submitted");
    await x.ok(x.marc, "POST", `/v1/expenses/${own}/approve`, { warningsShown: [] });
    expect(x.one(`SELECT state FROM expense WHERE id = '${own}'`), "control: another person approves it").toBe("approved");
  });

  it("EXP-43 the verdict names the passage 'hotel: at most €180 a night'", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Hotel", "member", [x.lumen]);
    await publishPolicy(x, x.lumen, {
      text: "3.1 Meals: at most €40 a person\n3.2 hotel: at most €180 a night",
      rules: [
        { appliesTo: "expense", kind: "flag", sentence: "Hotel above €180 a night", conditions: { counterpartyContains: ["hotel", "hôtel"], amountAbove: eur(18000) }, effect: { passage: "3.2" }, outcome: "out_of_policy" },
        { appliesTo: "expense", kind: "requirement", sentence: "A memo on every expense", conditions: {}, effect: { require: ["memo"] } },
      ],
    });
    const high = x.expense(49, { movementId: x.movement(49, { entityId: x.lumen, date: "2026-11-11", cents: 24000, counterparty: "Hôtel Rive Gauche" }), spender: lucas.personId, memo: "Client visit" });
    const fine = x.expense(50, { movementId: x.movement(50, { entityId: x.lumen, date: "2026-11-11", cents: 15000, counterparty: "Hôtel Rive Gauche" }), spender: lucas.personId, memo: "Client visit" });
    await x.ok(lucas, "POST", "/v1/expenses/submit", { expenseIds: [high, fine] });
    const h = await x.ok<Expense>(x.marc, "GET", `/v1/expenses/${high}`);
    expect(h.verdict).toBe("out_of_policy");
    expect(h.checks.map((c) => c.passage?.text), "the verdict cites the passage").toEqual(["hotel: at most €180 a night"]);
    expect(h.checks[0]?.reason).toContain("hotel: at most €180 a night");
    const f = await x.ok<Expense>(x.marc, "GET", `/v1/expenses/${fine}`);
    expect([f.verdict, f.checks.length], "control: €150.00 passes").toEqual(["ok", 0]);
  });
});
