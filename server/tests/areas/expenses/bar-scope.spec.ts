import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { freshEmail } from "../../high-risk/rig.js";
import { DB, sid, startExpensesRig } from "./expenses-rig.js";
import type { ExpRig, SignedIn } from "./expenses-rig.js";

/**
 * Bar promise 1 (plan-v2/batch-c-brief.md): an id of ANOTHER ORGANISATION, of a company OUTSIDE the caller's invite,
 * or of ANOTHER PERSON, in the path and in the body, answers 404 not_found and writes nothing, on every route of
 * v2-expenses that takes an id. Each call is compared with a snapshot of the area's tables and the event log.
 */
const T = 240_000;
let x: ExpRig;
let lucas: SignedIn;
type Ids = { exp: string[]; card: string[]; comment: string[]; memoRule: string[]; check: string[]; entity: string[]; person: string; attendee: string; requirement: string; document: string; optOut: string; own: string };
const ids = {} as Ids;
const q = (s: string) => `'${s}'`;

describe.skipIf(!DB)("bar 1: ids out of reach answer not_found and write nothing", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expbarscope");
    lucas = await x.person("Lucas Scope", "member", [x.aurore]);
    const sophie = await x.person("Sophie Scope", "member", [x.aurore]);
    const other = await x.rig.signUp({ email: freshEmail("otherorg"), personName: "Olivia Other", organisationName: "Other Group Scope", firstEntityName: "Other Centre" });
    const otherOrg = other.me.organisation.id;
    const otherEnt = other.me.entitiesInScope[0]!.id;
    ids.own = x.expense(1, { movementId: x.movement(1, { entityId: x.aurore, date: "2026-11-10", cents: 1000, counterparty: "Own Shop" }), spender: lucas.personId });
    const sophieExp = x.expense(2, { movementId: x.movement(2, { entityId: x.aurore, date: "2026-11-10", cents: 2000, counterparty: "Sophie Shop" }), spender: sophie.personId });
    const lumenExp = x.expense(3, { movementId: x.movement(3, { entityId: x.lumen, date: "2026-11-10", cents: 3000, counterparty: "Lumen Shop" }), spender: x.marc.personId });
    const otherExp = x.expense(4, { movementId: x.movement(4, { entityId: otherEnt, date: "2026-11-10", cents: 4000, counterparty: "Other Shop", iban: "BE68539007547034" }), spender: other.personId, organisationId: otherOrg });
    ids.exp = [sophieExp, lumenExp, otherExp];
    ids.card = [x.card(1, { entityId: x.lumen, last4: "1111", holder: null }), x.card(2, { entityId: otherEnt, last4: "2222", holder: null, organisationId: otherOrg })];
    const row = (table: string, cols: string, vals: string) => x.rig.sql(`INSERT INTO ${table} (${cols}) VALUES (${vals})`);
    ids.comment = [[sophieExp, x.org, x.aurore, 1], [lumenExp, x.org, x.lumen, 2], [otherExp, otherOrg, otherEnt, 3]].map(([e, o, en, n]) => {
      const id = sid("cmt", Number(n));
      row("comment", "id, organisation_id, entity_id, subject_type, subject_id, author_kind, author_id, text, format, source, mentions, document_ids", `${q(id)}, ${q(String(o))}, ${q(String(en))}, 'expense', ${q(String(e))}, 'person', NULL, 'Note', 'plain', 'web', '{}', '{}'`);
      return id;
    });
    ids.memoRule = [[sophie.personId, x.org, x.aurore, 1], [other.personId, otherOrg, otherEnt, 2]].map(([p, o, en, n]) => {
      const id = sid("mr", Number(n));
      row("memo_rule", "id, organisation_id, entity_id, person_id, scope, counterparty_key, text", `${q(id)}, ${q(String(o))}, ${q(String(en))}, ${q(String(p))}, 'supplier', 'shop', 'Memo'`);
      return id;
    });
    ids.check = [[sophieExp, x.org, x.aurore, 1], [lumenExp, x.org, x.lumen, 2], [otherExp, otherOrg, otherEnt, 3]].map(([e, o, en, n]) => {
      const id = sid("pc", Number(n));
      row("policy_check", "id, organisation_id, entity_id, subject_type, subject_id, source, verdict, reason", `${q(id)}, ${q(String(o))}, ${q(String(en))}, 'expense', ${q(String(e))}, 'rule', 'needs_review', 'Check'`);
      return id;
    });
    ids.entity = [x.lumen, otherEnt];
    ids.person = other.personId;
    ids.attendee = sid("att", 1);
    row("attendee", "id, organisation_id, entity_id, name, kind, healthcare_professional", `${q(ids.attendee)}, ${q(otherOrg)}, ${q(otherEnt)}, 'Jean Other', 'client', false`);
    ids.requirement = sid("rq", 1);
    row("requirement", "id, organisation_id, entity_id, expense_id, kind, state", `${q(ids.requirement)}, ${q(otherOrg)}, ${q(otherEnt)}, ${q(otherExp)}, 'receipt', 'missing'`);
    ids.document = sid("doc", 1);
    row("document", "id, entity_id, file_key, file_name, content_type, source, created_at", `${q(ids.document)}, ${q(otherEnt)}, 'k/other.jpg', 'other.jpg', 'image/jpeg', 'upload', now()`);
    ids.optOut = sid("mo", 1);
    row("mailbox_opt_out", "id, organisation_id, entity_id, email", `${q(ids.optOut)}, ${q(otherOrg)}, ${q(otherEnt)}, 'private@other.example'`);
  }, T);
  afterAll(async () => {
    await x?.close();
  }, T);

  /** Each call must answer exactly 404 not_found and leave every row as it was. */
  async function expectNotFound(calls: Array<[SignedIn, string, string, unknown?]>): Promise<void> {
    const wrong: string[] = [];
    for (const [who, method, url, body] of calls) {
      const before = x.snapshot();
      const a = await x.call(who, method, url, body ?? (method === "GET" || method === "DELETE" ? undefined : {}));
      const code = (a.body as { error?: { code?: string } } | null)?.error?.code;
      if (a.status !== 404 || code !== "not_found") wrong.push(`${method} ${url} → ${a.status} ${code ?? a.text.slice(0, 120)}`);
      else if (x.snapshot() !== before) wrong.push(`${method} ${url} → 404 but wrote a row`);
    }
    expect(wrong).toEqual([]);
  }

  /** The 12 expense routes with a path id, each as Lucas, on one expense out of his reach. */
  function expensePathCalls(e: string): Array<[SignedIn, string, string, unknown?]> {
    const body = { warningsShown: [], what: "x", purpose: "x", whyMissing: "x", signedName: "Lucas Scope", requirementIds: [sid("rq", 9)], reason: "lost", note: "n", kind: "changes", memo: "m" };
    const calls: Array<[SignedIn, string, string, unknown?]> = [
      [lucas, "GET", `/v1/expenses/${e}`], [lucas, "PATCH", `/v1/expenses/${e}`, { memo: "m" }], [lucas, "POST", `/v1/expenses/${e}/declaration`, body],
      [lucas, "PUT", `/v1/expenses/${e}/no-receipt`, { reason: "lost", note: null }], [lucas, "POST", `/v1/expenses/${e}/not-recognised`, { note: null }],
      [lucas, "POST", `/v1/expenses/${e}/receipts`, { documentId: ids.document }], [lucas, "DELETE", `/v1/expenses/${e}/receipts/${ids.document}`],
      [lucas, "POST", `/v1/expenses/${e}/structured-file`, { file: { fileName: "e.xml", contentType: "application/xml", contentBase64: "PEludm9pY2Uv" } }],
    ];
    for (const op of ["approve", "dismiss", "policy-wrong", "reject"]) calls.push([lucas, "POST", `/v1/expenses/${e}/${op}`, body]);
    return calls;
  }

  it("in the PATH: another person's expense, on the 12 expense routes", { timeout: T }, async () => {
    await expectNotFound(expensePathCalls(ids.exp[0]!));
  });

  it("in the PATH: an expense of a company outside the invite, on the 12 expense routes", { timeout: T }, async () => {
    await expectNotFound(expensePathCalls(ids.exp[1]!));
  });

  it("in the PATH: an expense of another organisation, on the 12 expense routes, and for a finance lead", { timeout: T }, async () => {
    const other = ids.exp[2]!;
    const body = { warningsShown: [], requirementIds: [sid("rq", 9)], note: "n", kind: "changes", reason: "r" };
    const calls = expensePathCalls(other);
    for (const op of ["approve", "dismiss", "policy-wrong", "reject"]) calls.push([x.marc, "POST", `/v1/expenses/${other}/${op}`, body]);
    calls.push([x.marc, "GET", `/v1/expenses/${other}`], [x.marc, "PATCH", `/v1/expenses/${other}`, { codings: [{ field: "ledger_account", value: "6140" }] }]);
    await expectNotFound(calls);
  });

  it("in the PATH: cards, comments and memo rules out of reach", { timeout: T }, async () => {
    const calls: Array<[SignedIn, string, string, unknown?]> = [];
    for (const c of ids.card) calls.push([lucas, "PATCH", `/v1/cards/${c}`, { holderPersonId: null }]);
    calls.push([x.marc, "PATCH", `/v1/cards/${ids.card[1]}`, { holderPersonId: null }]);
    for (const c of ids.comment) calls.push([lucas, "PATCH", `/v1/comments/${c}`, { text: "edited" }], [lucas, "DELETE", `/v1/comments/${c}`]);
    calls.push([x.marc, "DELETE", `/v1/comments/${ids.comment[2]}`]);
    for (const m of ids.memoRule) calls.push([lucas, "DELETE", `/v1/memo-rules/${m}`]);
    await expectNotFound(calls);
  });

  it("in the PATH: policy checks, entities and opt-outs out of reach", { timeout: T }, async () => {
    const calls: Array<[SignedIn, string, string, unknown?]> = [];
    for (const c of ids.check) calls.push([lucas, "POST", `/v1/policy-checks/${c}/overrule`, { verdict: "ok", reason: "fine" }]);
    calls.push([x.marc, "POST", `/v1/policy-checks/${ids.check[2]}/overrule`, { verdict: "ok", reason: "fine" }]);
    for (const en of ids.entity) calls.push([lucas, "GET", `/v1/entities/${en}/expense-policy`]);
    const otherEntity = ids.entity[1]!;
    calls.push([x.marc, "PUT", `/v1/entities/${otherEntity}/expense-policy/draft`, { rules: [], text: null, notes: null }]);
    calls.push([x.marc, "POST", `/v1/entities/${otherEntity}/expense-policy/publish`, { draftNumber: 1 }]);
    calls.push([x.marc, "POST", `/v1/entities/${otherEntity}/expense-policy/test`, { sample: { amount: { cents: 100, currency: "EUR" }, counterparty: "x", last4: null } }]);
    calls.push([x.marc, "DELETE", `/v1/mailbox-opt-outs/${ids.optOut}`]);
    await expectNotFound(calls);
  });

  it("in the BODY and the query: bulk lists and comment subjects holding an expense out of reach", { timeout: T }, async () => {
    const calls: Array<[SignedIn, string, string, unknown?]> = [];
    for (const e of ids.exp) {
      calls.push([lucas, "POST", "/v1/expenses/submit", { expenseIds: [ids.own, e] }], [lucas, "PATCH", "/v1/expenses", { expenseIds: [ids.own, e], memo: "m" }]);
      calls.push([lucas, "GET", `/v1/memo-suggestions?expenseId=${e}`], [lucas, "POST", "/v1/comments", { subjectType: "expense", subjectId: e, text: "hello" }]);
      calls.push([lucas, "PUT", "/v1/comments/subscription", { subjectType: "expense", subjectId: e, state: "subscribed" }], [lucas, "GET", `/v1/comments?subjectType=expense&subjectId=${e}`]);
    }
    await expectNotFound(calls);
  });

  it("in the BODY and the query: single ids of another organisation, and card filters out of reach", { timeout: T }, async () => {
    const calls: Array<[SignedIn, string, string, unknown?]> = [];
    const otherExp = ids.exp[2]!;
    calls.push([x.marc, "POST", "/v1/expenses/approve", { expenseIds: [otherExp] }], [x.marc, "POST", "/v1/expenses/remind", { expenseIds: [otherExp] }]);
    calls.push([x.marc, "POST", `/v1/entities/${x.aurore}/expense-policy/test`, { expenseId: otherExp }]);
    calls.push([lucas, "PATCH", `/v1/expenses/${ids.own}`, { attendeeIds: [ids.attendee] }], [lucas, "POST", `/v1/expenses/${ids.own}/receipts`, { documentId: ids.document }]);
    calls.push([x.marc, "PATCH", `/v1/cards/${x.card(3, { entityId: x.aurore, last4: "3333", holder: null })}`, { holderPersonId: ids.person }]);
    calls.push([x.marc, "POST", `/v1/expenses/${ids.own}/dismiss`, { requirementIds: [ids.requirement] }]);
    calls.push([lucas, "POST", "/v1/comments", { subjectType: "expense", subjectId: ids.own, text: "hi", mentions: [ids.person] }]);
    calls.push([lucas, "POST", "/v1/comments", { subjectType: "expense", subjectId: ids.own, text: "hi", documentIds: [ids.document] }]);
    for (const c of ids.card) calls.push([lucas, "GET", `/v1/expenses?cardId=${c}`]);
    await expectNotFound(calls);
  });
});
