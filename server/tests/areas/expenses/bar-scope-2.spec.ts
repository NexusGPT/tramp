import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { money, readValues } from "../../high-risk/rig.js";
import { DB, fixtureFile, startExpensesRig } from "./expenses-rig.js";
import type { Answer, ExpRig, SignedIn } from "./expenses-rig.js";

/**
 * Bar promise 1, the cases the first read found open (plan-v2/review-svc-expenses-tests.md): a member's OWN expense
 * of a company outside the invite; ANOTHER PERSON's document in the same company; filters naming an id out of reach.
 * Each answers exactly 404 not_found and writes nothing.
 */
const T = 240_000;
let x: ExpRig;
let lucas: SignedIn;
let sophie: SignedIn;
let own = "";
let lumenOwn = "";
let sophieDoc = "";
const code = (a: Answer) => (a.status < 400 ? `${a.status} ` : `${a.status} ${(a.body as { error?: { code?: string } } | null)?.error?.code ?? a.text.slice(0, 120)}`);

describe.skipIf(!DB)("bar 1 (round 3): company, another person's document, filters", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expbarscope2", { fixtures: { "sophie-doc": readValues({ supplier: "Nowhere", total: money(99999), date: "2026-01-01" }) } });
    lucas = await x.person("Lucas Company", "member", [x.aurore]);
    sophie = await x.person("Sophie Company", "member", [x.aurore]);
    own = x.expense(1, { movementId: x.movement(1, { entityId: x.aurore, date: "2026-11-10", cents: 1000, counterparty: "Own" }), spender: lucas.personId });
    // Lucas's own card payment in Lumen, a company his invite does not hold (his card before he moved, say)
    lumenOwn = x.expense(2, { movementId: x.movement(2, { entityId: x.lumen, date: "2026-11-10", cents: 2000, counterparty: "Lumen Shop" }), spender: lucas.personId });
    const up = await x.ok<{ items: Array<{ outcome: string }> }>(sophie, "POST", "/v1/expenses/missing/upload", { files: [fixtureFile("sophie-doc")] }, 201);
    expect(up.items[0]?.outcome, "control: Sophie's file is kept, unmatched").toBe("no_match");
    sophieDoc = x.one(`SELECT id FROM document WHERE created_by = '${sophie.personId}'`) ?? "";
  }, T);
  afterAll(async () => {
    await x?.close();
  }, T);

  async function refused(who: SignedIn, method: string, url: string, body?: unknown): Promise<string> {
    const before = x.snapshot();
    const a = await x.call(who, method, url, body);
    return x.snapshot() === before ? code(a) : `${code(a)} and wrote a row`;
  }

  it("a member's own expense in a company outside the invite answers not_found, in the path and in the body", { timeout: T }, async () => {
    expect(await refused(lucas, "GET", `/v1/expenses/${lumenOwn}`)).toBe("404 not_found");
    expect(await refused(lucas, "PATCH", `/v1/expenses/${lumenOwn}`, { memo: "mine" })).toBe("404 not_found");
    expect(await refused(lucas, "POST", "/v1/expenses/submit", { expenseIds: [own, lumenOwn] })).toBe("404 not_found");
    expect(code(await x.call(lucas, "GET", `/v1/expenses/${own}`)), "control: his expense in Aurore opens").toBe("200 ");
  });

  it("another person's document in the same company cannot be put on one's expense", { timeout: T }, async () => {
    expect(sophieDoc, "Sophie's document exists").toMatch(/^doc_/);
    expect(await refused(lucas, "POST", `/v1/expenses/${own}/receipts`, { documentId: sophieDoc })).toBe("404 not_found");
  });

  it("another person's document in the same company cannot be attached to a comment", { timeout: T }, async () => {
    expect(await refused(lucas, "POST", "/v1/comments", { subjectType: "expense", subjectId: own, text: "see file", documentIds: [sophieDoc] })).toBe("404 not_found");
  });

  it("a card filter naming another person answers not_found", { timeout: T }, async () => {
    expect(await refused(lucas, "GET", `/v1/cards?holderPersonId=${sophie.personId}`)).toBe("404 not_found");
    expect(code(await x.call(lucas, "GET", `/v1/cards?holderPersonId=${lucas.personId}`)), "control: his own cards").toBe("200 ");
  });

  it("a company filter out of the invite answers not_found (the core's input scope)", { timeout: T }, async () => {
    expect(await refused(lucas, "GET", `/v1/expenses?entityId=${x.lumen}`)).toBe("404 not_found");
    expect(await refused(lucas, "GET", `/v1/cards?entityId=${x.lumen}`)).toBe("404 not_found");
  });

  it("an approval group naming a person of another organisation answers not_found", { timeout: T }, async () => {
    const other = await x.rig.signUp({ email: `olivia-${Date.now().toString(36)}@tramp-hr.example`, personName: "Olivia Other", organisationName: "Other Group", firstEntityName: "Other Centre" });
    expect(await refused(x.marc, "POST", "/v1/expenses/approve", { groupKey: `person:${other.personId}` })).toBe("404 not_found");
    expect(code(await x.call(x.marc, "POST", "/v1/expenses/approve", { groupKey: `person:${lucas.personId}` })), "control: a group of his organisation").toBe("200 ");
  });
});
