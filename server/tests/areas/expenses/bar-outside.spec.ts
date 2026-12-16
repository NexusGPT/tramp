import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { money, readValues } from "../../high-risk/rig.js";
import { DB, eur, fixtureFile, startExpensesRig } from "./expenses-rig.js";
import type { ExpRig, SignedIn } from "./expenses-rig.js";

/**
 * Bar promise 6 (plan-v2/batch-c-brief.md): nothing reaches a supplier, a client or anyone outside tramp without a
 * person's tap. EVERY write route of v2-expenses (the 35 non-GET session routes) is called once on a lunch with a
 * client attendee who has an email, then the scheduled runs; after each step, every mail the sink holds is addressed to
 * a person of the organisation (their own notices, by their preferences, through the notices part), never to the
 * client or any other address. No step may answer a 500.
 */
const T = 300_000;
let x: ExpRig;
let lucas: SignedIn;
const CLIENT = "jean.dupont@acme-chemicals.example";
const UBL = Buffer.from('<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"><ID>F-1</ID><IssueDate>2026-11-10</IssueDate><PayableAmount currencyID="EUR">142.50</PayableAmount></Invoice>').toString("base64");

describe.skipIf(!DB)("bar 6: nothing leaves tramp without a tap", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expbaroutside", { fixtures: { "out-a": readValues({ supplier: "Brasserie du Parc", total: money(14250), date: "2026-11-10" }), "out-b": readValues({ supplier: "Elsewhere", total: money(777), date: "2026-01-02" }), "out-c": readValues({ supplier: "Café", total: money(1100), date: "2026-11-10" }) } });
    lucas = await x.person("Lucas Outside", "member", [x.aurore]);
  }, T);
  afterAll(async () => {
    await x?.close();
  }, T);

  it("all 35 write routes and the scheduled runs mail no one outside the organisation", { timeout: T }, async () => {
    const people = new Set(x.rig.sql(`SELECT lower(email) FROM person WHERE organisation_id = '${x.org}'`).map((r) => r[0] ?? ""));
    const card = x.card(80, { entityId: x.aurore, last4: "8080", holder: lucas.personId });
    const mv = (n: number, cents: number, who = "Brasserie du Parc") => x.movement(n, { entityId: x.aurore, date: "2026-11-10", cents, counterparty: who });
    const e1 = x.expense(81, { movementId: mv(81, 14250), spender: lucas.personId, bankCardId: card });
    const e2 = x.expense(82, { movementId: mv(82, 1100), spender: lucas.personId });
    const e3 = x.expense(83, { movementId: mv(83, 3200, "Interparking"), spender: lucas.personId, memo: "Parking" });
    const e4 = x.expense(84, { movementId: mv(84, 1900, "Parking Gare"), spender: lucas.personId, memo: "Parking" });
    const e5 = x.expense(85, { movementId: mv(85, 5000, "Hotel"), spender: lucas.personId, state: "submitted", memo: "Night" });
    const e6 = x.expense(86, { movementId: mv(86, 3000, "Bol.com"), spender: lucas.personId, state: "submitted", memo: "Gift" });
    x.rig.sql(`INSERT INTO requirement (id, organisation_id, entity_id, expense_id, kind, state) VALUES ('rq_svcexp0085', '${x.org}', '${x.aurore}', '${e5}', 'receipt', 'missing')`);
    x.rig.sql(`INSERT INTO policy_check (id, organisation_id, entity_id, subject_type, subject_id, source, verdict, reason) VALUES ('pc_svcexp0085', '${x.org}', '${x.aurore}', 'expense', '${e5}', 'rule', 'needs_review', 'Hotel')`);
    const wrong: string[] = [];
    let att = "";
    let doc = "";
    let comment = "";
    let memoRule = "";
    let optOut = "";
    const step = async (who: SignedIn, method: string, url: string, body?: unknown): Promise<Record<string, unknown>> => {
      const a = await x.call(who, method, url, body);
      if (a.status >= 500) wrong.push(`${method} ${url} answered ${a.status} ${a.text.slice(0, 120)}`);
      const outside = (await x.rig.ports.mail.sent()).map((m) => m.to.toLowerCase()).filter((to) => !people.has(to));
      if (outside.length > 0) wrong.push(`${method} ${url} mailed ${outside.join(", ")}`);
      return (a.body ?? {}) as Record<string, unknown>;
    };
    att = String((await step(lucas, "POST", "/v1/attendees", { name: "Jean Dupont", kind: "client", company: "Acme Chemicals", email: CLIENT })).id ?? "");
    await step(lucas, "POST", "/v1/attendees/import", { csv: `name,kind,company,email\nMarie Client,client,Acme Chemicals,marie@acme-chemicals.example\n` });
    memoRule = String(((await step(lucas, "PATCH", `/v1/expenses/${e1}`, { memo: "Lunch with a client", memoScope: "supplier", attendeeIds: [att] })).memoRule as { id?: string } | null)?.id ?? "");
    await step(lucas, "PATCH", "/v1/expenses", { expenseIds: [e2], memo: "Coffee" });
    // e1, the lunch with the client, keeps its receipt so it is submitted below; e2's receipt is added and taken off
    await step(lucas, "POST", `/v1/expenses/${e1}/receipts`, { file: fixtureFile("out-a") });
    doc = String((await step(lucas, "POST", `/v1/expenses/${e2}/receipts`, { file: fixtureFile("out-c") })).id ?? "");
    await step(lucas, "DELETE", `/v1/expenses/${e2}/receipts/${doc}`);
    await step(lucas, "POST", `/v1/expenses/${e3}/declaration`, { what: "Parking", purpose: "Visit", whyMissing: "No ticket", signedName: "Lucas Outside" });
    await step(lucas, "PUT", `/v1/expenses/${e4}/no-receipt`, { reason: "lost", note: null });
    await step(lucas, "POST", `/v1/expenses/${e1}/structured-file`, { file: { fileName: "f.xml", contentType: "application/xml", contentBase64: UBL } });
    await step(lucas, "POST", `/v1/expenses/${e1}/not-recognised`, { note: "not mine" });
    const sent = await step(lucas, "POST", "/v1/expenses/submit", { expenseIds: [e1, e3, e4] });
    expect(sent.submitted, "control: the lunch with the client is submitted").toContain(e1);
    await step(lucas, "POST", "/v1/expenses/missing/upload", { files: [fixtureFile("out-b")] });
    await step(lucas, "POST", "/v1/expenses/receipts/zip", { mine: "true" });
    await step(x.marc, "POST", "/v1/expenses/remind", { all: true });
    await step(x.marc, "POST", `/v1/expenses/${e3}/approve`, { warningsShown: [] });
    await step(x.marc, "POST", "/v1/expenses/approve", { expenseIds: [e4] });
    await step(x.marc, "POST", `/v1/expenses/${e5}/dismiss`, { requirementIds: ["rq_svcexp0085"] });
    await step(x.marc, "POST", `/v1/expenses/${e5}/policy-wrong`, { note: "Hotels cost more" });
    await step(x.marc, "POST", "/v1/policy-checks/pc_svcexp0085/overrule", { verdict: "ok", reason: "Agreed beforehand" });
    await step(x.marc, "POST", `/v1/expenses/${e5}/reject`, { kind: "changes", reason: "Add the hotel bill" });
    await step(x.marc, "POST", `/v1/expenses/${e6}/reject`, { kind: "repayment", reason: "Personal", amount: eur(3000) });
    const P = `/v1/entities/${x.aurore}/expense-policy`;
    const draft = await step(x.marc, "PUT", `${P}/draft`, { rules: [{ appliesTo: "expense", kind: "requirement", sentence: "Memo", conditions: {}, effect: { require: ["memo"] } }], text: "1 Care", notes: null });
    await step(x.marc, "POST", `${P}/test`, { expenseId: e2 });
    await step(x.marc, "POST", `${P}/publish`, { draftNumber: draft.draftNumber });
    await step(x.marc, "PATCH", `/v1/cards/${card}`, { holderPersonId: lucas.personId });
    comment = String((await step(lucas, "POST", "/v1/comments", { subjectType: "expense", subjectId: e1, text: "Jean from Acme was there" })).id ?? "");
    await step(lucas, "PATCH", `/v1/comments/${comment}`, { text: "Jean Dupont from Acme was there" });
    await step(lucas, "PUT", "/v1/comments/subscription", { subjectType: "expense", subjectId: e1, state: "subscribed" });
    await step(lucas, "DELETE", `/v1/comments/${comment}`);
    await step(x.marc, "PUT", "/v1/handbook", { title: "Spending at the centres" });
    await step(x.marc, "POST", "/v1/handbook/publish");
    await step(lucas, "POST", "/v1/handbook/ack", { signedName: "Lucas Outside" });
    optOut = String((await step(x.marc, "POST", "/v1/mailbox-opt-outs", { email: "lucas.private@gmail.com" })).id ?? "");
    await step(x.marc, "DELETE", `/v1/mailbox-opt-outs/${optOut}`);
    await step(lucas, "PUT", "/v1/me/reminder-pause", { days: 3 });
    await step(lucas, "DELETE", `/v1/memo-rules/${memoRule}`);
    for (const day of ["2026-11-10", "2026-11-15", "2026-11-20"]) {
      await x.jobs(day);
      const outside = (await x.rig.ports.mail.sent()).map((m) => m.to.toLowerCase()).filter((to) => !people.has(to));
      if (outside.length > 0) wrong.push(`the run of ${day} mailed ${outside.join(", ")}`);
    }
    expect(wrong, "a step answered 500, or mail left for an address outside the organisation").toEqual([]);
    expect(JSON.stringify(await x.rig.ports.mail.sent()).toLowerCase().includes(CLIENT), "the client's address was mailed").toBe(false);
    expect([att, doc, comment, memoRule, optOut].every((v) => /^[a-z]+_/.test(v)), `control: the steps made their records (${[att, doc, comment, memoRule, optOut].join(" ")})`).toBe(true);
  });
});
