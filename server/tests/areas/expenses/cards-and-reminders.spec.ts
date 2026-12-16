import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DB, eur, publishPolicy, sid, startExpensesRig } from "./expenses-rig.js";
import type { ExpRig } from "./expenses-rig.js";

type Row = { id: string; memo: string | null; memoSource: string | null; movement: { id: string } };
type List = { items: Row[] };
const T = 180_000;
let x: ExpRig;

describe.skipIf(!DB)("expenses: card movements, requirements, notices and reminders", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expcards");
  }, 240_000);
  afterAll(async () => {
    await x?.close();
  }, 240_000);

  it("EXP-01 a card 4421 movement of Lumen shows in Lucas's My expenses after one run", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Martin", "member", [x.lumen]);
    x.card(1, { entityId: x.lumen, last4: "4421", holder: lucas.personId });
    const mv = x.movement(1, { entityId: x.lumen, date: "2026-11-16", cents: 8640, counterparty: "Brasserie du Parc", reference: "card 4421" });
    const noCard = x.movement(2, { entityId: x.lumen, date: "2026-11-16", cents: 1200, counterparty: "Transfer to supplier", reference: "invoice 77" });
    await x.jobs("2026-11-17");
    const mine = await x.ok<List>(lucas, "GET", "/v1/expenses?mine=true");
    expect(mine.items.map((e) => e.movement.id), "the card movement is Lucas's expense").toContain(mv);
    expect(mine.items.map((e) => e.movement.id), "control: a movement with no card is no expense").not.toContain(noCard);
    expect(x.one(`SELECT count(*) FROM expense WHERE movement_id = '${mv}'`), "one expense, also after a second run").toBe("1");
    await x.jobs("2026-11-17");
    expect(x.one(`SELECT count(*) FROM expense WHERE movement_id = '${mv}'`)).toBe("1");
  });

  it("EXP-04 the notice lists 'receipt, memo' and its link opens that expense", { timeout: T }, async () => {
    // Cobalt has no expense policy, so its expenses carry the default rule set (receipt and memo)
    const lucas = await x.person("Lucas Notice", "member", [x.cobalt]);
    x.card(2, { entityId: x.cobalt, last4: "4422", holder: lucas.personId });
    const mv = x.movement(3, { entityId: x.cobalt, date: "2026-11-16", cents: 3150, counterparty: "Verdalia", reference: "CARTE 4422" });
    await x.jobs("2026-11-17");
    const expId = x.one(`SELECT id FROM expense WHERE movement_id = '${mv}'`);
    const notice = x.rig.sql(`SELECT facts->>'missing', link_path FROM notice WHERE recipient_person_id = '${lucas.personId}' AND kind LIKE 'expense%'`);
    expect(notice.length, "one notice for the one expense").toBe(1);
    expect(notice[0]![0], "the notice lists what is missing").toBe("receipt, memo");
    expect(notice[0]![1], "the link points at the expense").toBe(`/expenses/${expId}`);
    const opened = await x.ok<{ id: string }>(lucas, "GET", `/v1${notice[0]![1]}`);
    expect(opened.id, "the link opens that expense").toBe(expId);
  });

  it("EXP-16 'Forget memo' stops the recurring memo on the next payment", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Memo", "member", [x.lumen]);
    x.card(3, { entityId: x.lumen, last4: "5512", holder: lucas.personId });
    const first = x.movement(4, { entityId: x.lumen, date: "2026-11-10", cents: 6000, counterparty: "Shell Station", reference: "card 5512" });
    await x.jobs("2026-11-10");
    const firstId = x.one(`SELECT id FROM expense WHERE movement_id = '${first}'`)!;
    const saved = await x.ok<{ memoRule: { id: string } | null }>(lucas, "PATCH", `/v1/expenses/${firstId}`, { memo: "Fuel for the van", memoScope: "supplier" });
    expect(saved.memoRule?.id, "a recurring memo is a memo rule").toMatch(/^mr_/);
    const second = x.movement(5, { entityId: x.lumen, date: "2026-11-12", cents: 5500, counterparty: "Shell Station", reference: "card 5512" });
    await x.jobs("2026-11-12");
    const secondRow = await x.ok<Row>(lucas, "GET", `/v1/expenses/${x.one(`SELECT id FROM expense WHERE movement_id = '${second}'`)}`);
    expect([secondRow.memo, secondRow.memoSource], "control: the recurring memo fills the next payment").toEqual(["Fuel for the van", "recurring"]);
    const tips = await x.ok<{ items: Array<{ memo: string }> }>(lucas, "GET", `/v1/memo-suggestions?expenseId=${secondRow.id}`);
    expect(tips.items.length, "at most 3 suggestions").toBeLessThanOrEqual(3);
    await x.ok(lucas, "DELETE", `/v1/memo-rules/${saved.memoRule!.id}`);
    const third = x.movement(6, { entityId: x.lumen, date: "2026-11-14", cents: 5800, counterparty: "Shell Station", reference: "card 5512" });
    await x.jobs("2026-11-14");
    expect(x.one(`SELECT coalesce(memo, '<none>') FROM expense WHERE movement_id = '${third}'`), "after Forget memo the next payment has no memo").toBe("<none>");
  });

  it("EXP-21 a €24 meal asks no receipt under 'Receipt needed from €25'", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Rules", "member", [x.aurore]);
    await publishPolicy(x, x.aurore, {
      rules: [
        { appliesTo: "expense", kind: "requirement", sentence: "Receipt needed from €25", conditions: { amountFrom: eur(2500) }, effect: { require: ["receipt"] } },
        { appliesTo: "expense", kind: "requirement", sentence: "A memo on every expense", conditions: {}, effect: { require: ["memo"] } },
      ],
    });
    const meal = x.expense(1, { movementId: x.movement(7, { entityId: x.aurore, date: "2026-11-15", cents: 2400, counterparty: "Snack Lumière" }), spender: lucas.personId });
    const dinner = x.expense(2, { movementId: x.movement(8, { entityId: x.aurore, date: "2026-11-15", cents: 2500, counterparty: "Snack Lumière" }), spender: lucas.personId });
    const of = async (id: string) => (await x.ok<{ missing: string[] }>(lucas, "GET", `/v1/expenses/${id}`)).missing;
    expect(await of(meal), "€24.00: no receipt asked").toEqual(["memo"]);
    expect(await of(dinner), "control: €25.00 asks the receipt").toEqual(["receipt", "memo"]);
  });

  it("EXP-27 after 'I have no receipt' the planned reminder is not sent", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Reminder", "member", [x.cobalt]);
    const declared = x.expense(3, { movementId: x.movement(9, { entityId: x.cobalt, date: "2026-11-11", cents: 1900, counterparty: "Parking Gare" }), spender: lucas.personId, memo: "Parking" });
    const waiting = x.expense(4, { movementId: x.movement(10, { entityId: x.cobalt, date: "2026-11-11", cents: 2100, counterparty: "Parking Gare" }), spender: lucas.personId, memo: "Parking" });
    const sent = (id: string) => Number(x.one(`SELECT count(*) FROM notice WHERE dedupe_key LIKE 'expense:${id}:%'`));
    await x.jobs("2026-11-12");
    expect([sent(declared), sent(waiting)], "control: each expense with a missing receipt got its first notice").toEqual([1, 1]);
    await x.ok(lucas, "PUT", `/v1/expenses/${declared}/no-receipt`, { reason: "lost", note: "The ticket machine was broken" });
    await x.jobs("2026-11-17");
    expect(sent(declared), "no reminder after 'I have no receipt'").toBe(1);
    expect(sent(waiting), "control: the other expense gets its reminder").toBe(2);
    expect(sid("exp", 3)).toBe(declared);
  });
});
