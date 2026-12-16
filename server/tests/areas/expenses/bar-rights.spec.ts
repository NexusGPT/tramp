import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerRolePolicy } from "../../../src/core/access.js";
import { DB, eur, startExpensesRig } from "./expenses-rig.js";
import type { Answer, ExpRig, SignedIn } from "./expenses-rig.js";

/**
 * Bar promise 2 (plan-v2/batch-c-brief.md): each role expenses.md refuses is refused; a person on hold is refused; a
 * right taken away is refused at the very next call; nobody decides on what they added themselves.
 * Red first: EXP_BAR_MUTANT=open-rights registers a role policy that allows every action (the rights check broken).
 */
const T = 240_000;
let x: ExpRig;
let lucas: SignedIn;
let ana: SignedIn;
let ines: SignedIn;
const refused = (a: Answer) => `${a.status} ${(a.body as { error?: { code?: string } } | null)?.error?.code ?? a.text.slice(0, 80)}`;

describe.skipIf(!DB)("bar 2: rights", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expbarrights");
    if (process.env.EXP_BAR_MUTANT === "open-rights") registerRolePolicy({ name: "mutant-open", order: -100, decide: () => "allow" });
    lucas = await x.person("Lucas Rights", "member", [x.aurore]);
    ana = await x.person("Ana Accountant", "accountant");
    ines = await x.person("Ines Lead", "finance_lead");
  }, T);
  afterAll(async () => {
    await x?.close();
  }, T);

  it("a member is refused the reviewer's, the admin's and the connection's requests", { timeout: T }, async () => {
    // Lucas's own expense: he reaches it, so the refusal is the right's, never the scope's
    const own = x.expense(10, { movementId: x.movement(10, { entityId: x.aurore, date: "2026-11-10", cents: 1500, counterparty: "Bakery" }), spender: lucas.personId, state: "submitted", memo: "Bread" });
    const card = x.card(10, { entityId: x.aurore, last4: "1010", holder: lucas.personId });
    const got = [
      refused(await x.call(lucas, "POST", `/v1/expenses/${own}/approve`, { warningsShown: [] })),
      refused(await x.call(lucas, "POST", "/v1/expenses/approve", { expenseIds: [own] })),
      refused(await x.call(lucas, "PATCH", `/v1/cards/${card}`, { holderPersonId: null })),
      refused(await x.call(lucas, "PUT", `/v1/entities/${x.aurore}/expense-policy/draft`, { rules: [], text: null, notes: null })),
      refused(await x.call(lucas, "GET", "/v1/mailbox-opt-outs")),
      refused(await x.call(lucas, "PUT", "/v1/handbook", { title: "Mine" })),
    ];
    expect(got, "each answers 403 not_allowed").toEqual(Array(6).fill("403 not_allowed"));
    expect(x.one(`SELECT state FROM expense WHERE id = '${own}'`)).toBe("submitted");
  });

  it("an accountant reads, and is refused every write of a spender or a reviewer", { timeout: T }, async () => {
    const mv = x.movement(11, { entityId: x.aurore, date: "2026-11-11", cents: 2500, counterparty: "Taxi" });
    const id = x.expense(11, { movementId: mv, spender: lucas.personId, state: "submitted", memo: "Ride" });
    expect((await x.call(ana, "GET", `/v1/expenses/${id}`)).status, "control: the accountant reads it").toBe(200);
    const got = [
      refused(await x.call(ana, "POST", `/v1/expenses/${id}/approve`, { warningsShown: [] })),
      refused(await x.call(ana, "POST", `/v1/expenses/${id}/reject`, { kind: "changes", reason: "no" })),
      refused(await x.call(ana, "PATCH", `/v1/expenses/${id}`, { memo: "changed" })),
      refused(await x.call(ana, "POST", "/v1/expenses/submit", { expenseIds: [id] })),
    ];
    expect(got).toEqual(Array(4).fill("403 not_allowed"));
    expect(x.rig.sql(`SELECT state, memo FROM expense WHERE id = '${id}'`)[0]).toEqual(["submitted", "Ride"]);
  });

  it("a finance lead never approves, rejects, dismisses or overrules on their own expense", { timeout: T }, async () => {
    const id = x.expense(12, { movementId: x.movement(12, { entityId: x.aurore, date: "2026-11-12", cents: 5200, counterparty: "Taxis Verts" }), spender: ines.personId, state: "submitted", memo: "Taxi" });
    x.rig.sql(`INSERT INTO policy_check (id, organisation_id, entity_id, subject_type, subject_id, source, verdict, reason) VALUES ('pc_svcexp0012', '${x.org}', '${x.aurore}', 'expense', '${id}', 'rule', 'out_of_policy', 'Over the line')`);
    const got = [
      refused(await x.call(ines, "POST", `/v1/expenses/${id}/approve`, { warningsShown: [] })),
      refused(await x.call(ines, "POST", `/v1/expenses/${id}/reject`, { kind: "repayment", reason: "mine", amount: eur(100) })),
      refused(await x.call(ines, "POST", `/v1/expenses/${id}/dismiss`, { requirementIds: ["rq_svcexp0012"] })),
      refused(await x.call(ines, "POST", "/v1/policy-checks/pc_svcexp0012/overrule", { verdict: "ok", reason: "fine" })),
    ];
    expect(got).toEqual(Array(4).fill("403 not_allowed"));
    const bulk = await x.ok<{ items: Array<{ outcome: string; code?: string }> }>(ines, "POST", "/v1/expenses/approve", { expenseIds: [id] });
    expect(bulk.items.map((i) => `${i.outcome} ${i.code}`), "the bulk approval refuses the own row").toEqual(["refused not_allowed"]);
    expect(x.rig.sql(`SELECT e.state, c.verdict, c.overruled_by IS NULL FROM expense e JOIN policy_check c ON c.subject_id = e.id WHERE e.id = '${id}'`)[0]).toEqual(["submitted", "out_of_policy", "t"]);
  });

  it("a person put on hold, and a finance lead made a member, are refused at the next call", { timeout: T }, async () => {
    const lead = await x.person("Paul Lead", "finance_lead");
    const two = x.expense(14, { movementId: x.movement(14, { entityId: x.aurore, date: "2026-11-13", cents: 800, counterparty: "Coffee" }), spender: lucas.personId, state: "submitted", memo: "Coffee" });
    const draft = { rules: [], text: "1 Spend with care", notes: null };
    await x.ok(lead, "PUT", `/v1/entities/${x.aurore}/expense-policy/draft`, draft);
    x.rig.sql(`UPDATE person SET role = 'member', whole_organisation = false WHERE id = '${lead.personId}'`);
    x.rig.sql(`INSERT INTO person_entity (person_id, entity_id, organisation_id) VALUES ('${lead.personId}', '${x.aurore}', '${x.org}') ON CONFLICT DO NOTHING`);
    const before = x.snapshot();
    expect(refused(await x.call(lead, "PUT", `/v1/entities/${x.aurore}/expense-policy/draft`, draft)), "the right taken away is refused at once").toBe("403 not_allowed");
    expect(x.snapshot(), "and writes nothing").toBe(before);
    x.rig.sql(`UPDATE person SET status = 'on_hold' WHERE id = '${lucas.personId}'`);
    const held = refused(await x.call(lucas, "PATCH", `/v1/expenses/${two}`, { memo: "held" }));
    expect(["401 signed_out", "403 not_allowed"], `a person on hold is refused (${held})`).toContain(held);
    expect(x.rig.sql(`SELECT state, memo FROM expense WHERE id = '${two}'`)[0]).toEqual(["submitted", "Coffee"]);
    x.rig.sql(`UPDATE person SET status = 'active' WHERE id = '${lucas.personId}'`);
  });
});
