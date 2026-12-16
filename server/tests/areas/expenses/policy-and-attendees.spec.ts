import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DB, eur, publishPolicy, startExpensesRig } from "./expenses-rig.js";
import type { ExpRig } from "./expenses-rig.js";

const T = 180_000;
let x: ExpRig;

describe.skipIf(!DB)("expenses: the policy draft and the attendee book", () => {
  beforeAll(async () => {
    x = await startExpensesRig("exppolicy");
  }, 240_000);
  afterAll(async () => {
    await x?.close();
  }, 240_000);

  it("EXP-20 a CSV row with no name is refused and named; nothing of that import is stored", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Book", "member", [x.aurore]);
    const count = () => Number(x.one(`SELECT count(*) FROM attendee WHERE organisation_id = '${x.org}'`));
    const before = count();
    const bad = await x.call(lucas, "POST", "/v1/attendees/import", { csv: "name,kind,company,email\nJean Dupont,client,Acme Chemicals,\n,client,Other Co,someone@client.example\n" });
    expect(bad.status, bad.text).toBe(400);
    const fields = (bad.body as { error: { fields?: Array<{ path: string; problem: string }> } }).error.fields ?? [];
    expect(fields, "the refusal names row 2 and its missing name").toEqual([{ path: "csv.row.2.name", problem: "no name" }]);
    expect(count(), "nothing of the refused import is stored").toBe(before);
    const good = await x.ok<{ items: Array<{ id: string; name: string }> }>(lucas, "POST", "/v1/attendees/import", { csv: "name,kind,company,email\nJean Dupont,client,Acme Chemicals,\nSophie Leroy,employee,,\n" }, 201);
    expect(good.items.map((a) => a.name), "control: a clean file is imported").toEqual(["Jean Dupont", "Sophie Leroy"]);
    expect(count()).toBe(before + 2);
  });

  it("EXP-45 a draft changes no verdict before Publish", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Draft", "member", [x.aurore]);
    const memo = { appliesTo: "expense", kind: "requirement", sentence: "A memo on every expense", conditions: {}, effect: { require: ["memo"] } };
    await publishPolicy(x, x.aurore, { text: "1 Spend with care", rules: [memo] });
    const hotel = x.expense(70, { movementId: x.movement(70, { entityId: x.aurore, date: "2026-11-12", cents: 30000, counterparty: "Hotel Central" }), spender: lucas.personId, memo: "Night in Brussels" });
    await x.ok(lucas, "POST", "/v1/expenses/submit", { expenseIds: [hotel] });
    const verdict = () => x.one(`SELECT verdict FROM expense WHERE id = '${hotel}'`);
    expect(verdict(), "control: under the published rules the hotel passes").toBe("ok");
    const draft = await x.ok<{ draftNumber: number }>(x.marc, "PUT", `/v1/entities/${x.aurore}/expense-policy/draft`, {
      text: "1 Spend with care\n3.2 hotel: at most €180 a night", notes: null,
      rules: [memo, { appliesTo: "expense", kind: "flag", sentence: "Hotel above €180", conditions: { counterpartyContains: ["hotel"], amountAbove: eur(18000) }, effect: { passage: "3.2" }, outcome: "out_of_policy" }],
    });
    const preview = await x.ok<{ verdict: string }>(x.marc, "POST", `/v1/entities/${x.aurore}/expense-policy/test`, { expenseId: hotel });
    expect(preview.verdict, "control: the draft would flag it").toBe("out_of_policy");
    expect(verdict(), "the draft changed no verdict").toBe("ok");
    expect(x.one(`SELECT count(*) FROM policy_check WHERE subject_id = '${hotel}'`), "the test stored nothing").toBe("0");
    await x.ok(x.marc, "POST", `/v1/entities/${x.aurore}/expense-policy/publish`, { draftNumber: draft.draftNumber });
    expect(verdict(), "control: Publish re-checks the waiting expense").toBe("out_of_policy");
  });
});
