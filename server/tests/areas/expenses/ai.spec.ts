import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerAreaPort } from "../../../src/ports/v2/index.js";
import type { AreaPorts } from "../../../src/ports/v2/index.js";
import { DB, publishPolicy, sid, startExpensesRig } from "./expenses-rig.js";
import type { ExpRig } from "./expenses-rig.js";

/**
 * The AI port belongs to svc-ai-helpers (ai-agents.md). These tests register a STAND-IN port that answers fixed
 * proposals and records every prompt, so the expenses part is proven on what it sends and what it keeps.
 */
const T = 180_000;
const prompts: Array<{ kind: string; subjectId: string; prompt: Record<string, unknown> }> = [];
const stand: AreaPorts["ai"] = {
  propose: async (input) => {
    prompts.push({ kind: input.kind, subjectId: input.subjectId, prompt: input.prompt });
    const value: Record<string, string> = input.kind === "expense_memo" ? { memo: "Lunch (AI)" } : { change: "Raise the hotel line to €200", passageNumber: "3.2" };
    return {
      id: sid("prop", prompts.length), organisationId: input.organisationId, subjectType: input.subjectType, subjectId: input.subjectId,
      helperId: sid("hlp", 1), callId: sid("aicl", prompts.length), kind: input.kind, value, reason: "stand-in", confidence: 95, fields: null,
      sources: [{ kind: "stand-in" }], policyVersion: null, state: "proposed", decidedBy: null, decidedAt: null, decisionNote: null, feedback: null, entityId: null, approvalTaskId: null,
    };
  },
};
let x: ExpRig;
let unregister: () => void = () => undefined;

describe.skipIf(!DB)("expenses: what reaches the AI and what it may change", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expai");
    unregister = registerAreaPort("ai", stand);
  }, 240_000);
  afterAll(async () => {
    unregister();
    await x?.close();
  }, 240_000);

  const versions = (entityId: string) => x.one(`SELECT count(*) || ':' || coalesce(max(number), 0) FROM policy_version WHERE entity_id = '${entityId}'`);

  it("EXP-47 a 'Policy is wrong' proposal that is skipped changes no policy version", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Wrong", "member", [x.aurore]);
    await publishPolicy(x, x.aurore, { text: "3.2 hotel: at most €180 a night", rules: [] });
    const id = x.expense(60, { movementId: x.movement(60, { entityId: x.aurore, date: "2026-11-11", cents: 19000, counterparty: "Hôtel du Lac" }), spender: lucas.personId, state: "submitted", memo: "Stay" });
    const before = versions(x.aurore);
    const noKey = await x.call(x.marc, "POST", `/v1/expenses/${id}/policy-wrong`, { note: "Hotels cost more in Paris" });
    expect([noKey.status, (noKey.body as { error?: { code?: string } }).error?.code], "control: no AI key, no proposal").toEqual([409, "needs_ai_key"]);
    expect(prompts.length, "nothing was sent without a key").toBe(0);
    const connection = x.one(`SELECT c.id FROM connection c JOIN entity e ON e.id = c.entity_id WHERE e.organisation_id = '${x.org}' ORDER BY c.id LIMIT 1`);
    x.rig.sql(`INSERT INTO ai_key (id, organisation_id, connection_id, external_id, name, provider_state, labels, excluded_from_person_limit, auto_lock)
      VALUES ('${sid("aik", 1)}', '${x.org}', '${connection}', 'key-1', 'Stand-in key', 'active', '{}', false, false)`);
    const proposed = await x.ok<{ proposal: { id: string; state: string } }>(x.marc, "POST", `/v1/expenses/${id}/policy-wrong`, { note: "Hotels cost more in Paris" });
    expect(proposed.proposal.state, "control: the proposal waits for the admin").toBe("proposed");
    expect(versions(x.aurore), "no policy version was added or changed by the report").toBe(before);
  });

  it("EXP-03 a memo a rule set stays when the AI proposes another", { timeout: T }, async () => {
    const lucas = await x.person("Lucas Fill", "member", [x.cobalt]);
    x.card(60, { entityId: x.cobalt, last4: "7001", holder: lucas.personId });
    const first = x.movement(61, { entityId: x.cobalt, date: "2026-11-09", cents: 1800, counterparty: "Cantine Sud", reference: "card 7001" });
    await x.jobs("2026-11-09");
    const firstId = x.one(`SELECT id FROM expense WHERE movement_id = '${first}'`)!;
    await x.ok(lucas, "PATCH", `/v1/expenses/${firstId}`, { memo: "Team lunch", memoScope: "supplier" });
    const ruled = x.movement(62, { entityId: x.cobalt, date: "2026-11-12", cents: 1900, counterparty: "Cantine Sud", reference: "card 7001" });
    const open = x.movement(63, { entityId: x.cobalt, date: "2026-11-12", cents: 2300, counterparty: "Pizzeria Nord", reference: "card 7001" });
    await x.jobs("2026-11-12");
    const memoOf = (mv: string) => x.rig.sql(`SELECT memo, memo_source FROM expense WHERE movement_id = '${mv}'`)[0];
    const asked = (mv: string) => prompts.some((p) => p.kind === "expense_memo" && p.subjectId === x.one(`SELECT id FROM expense WHERE movement_id = '${mv}'`));
    expect([asked(ruled), asked(open)], "the AI proposed a memo for both payments").toEqual([true, true]);
    expect(memoOf(ruled), "the rule's memo stays").toEqual(["Team lunch", "recurring"]);
    expect(memoOf(open), "control: an empty memo takes the AI's").toEqual(["Lunch (AI)", "ai"]);
  });
});
