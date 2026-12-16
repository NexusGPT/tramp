import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { areaPort } from "../../../src/ports/v2/index.js";
import { money, readValues } from "../../high-risk/rig.js";
import { DB, eur, fixtureFile, startExpensesRig } from "./expenses-rig.js";
import type { ExpRig, SignedIn } from "./expenses-rig.js";

/**
 * Bar promise 3 (plan-v2/batch-c-brief.md): two simultaneous identical writes (two taps, two jobs, a retry) give
 * exactly ONE effect. Each case sends the same call twice at once (Promise.all) and counts the rows it made.
 */
const T = 240_000;
let x: ExpRig;
let lucas: SignedIn;
const read = (supplier: string, cents: number, date: string) => readValues({ supplier, total: money(cents), date });
const statuses = (answers: Array<{ status: number }>) => answers.map((a) => a.status).sort();
const count = (query: string) => Number(x.one(query));

describe.skipIf(!DB)("bar 3: twice is once", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expbartwice", {
      fixtures: { "twice-a": read("Garage Est", 3100, "2026-11-09"), "twice-b": read("Garage Ouest", 3200, "2026-11-09") },
    });
    lucas = await x.person("Lucas Twice", "member", [x.aurore]);
  }, T);
  afterAll(async () => {
    await x?.close();
  }, T);

  it("the same receipt attached twice at once is one document and one pair", { timeout: T }, async () => {
    const mv = x.movement(20, { entityId: x.aurore, date: "2026-11-09", cents: 3100, counterparty: "Garage Est" });
    const id = x.expense(20, { movementId: mv, spender: lucas.personId });
    const both = await Promise.all([1, 2].map(() => x.call(lucas, "POST", `/v1/expenses/${id}/receipts`, { file: fixtureFile("twice-a") })));
    expect(statuses(both)).toEqual([201, 201]);
    expect([count(`SELECT count(*) FROM pair WHERE movement_id = '${mv}'`), count(`SELECT count(*) FROM document d JOIN pair p ON p.document_id = d.id WHERE p.movement_id = '${mv}'`)]).toEqual([1, 1]);
  });

  it("the same file dropped twice at once on Missing items is one document and one pair", { timeout: T }, async () => {
    const mv = x.movement(21, { entityId: x.aurore, date: "2026-11-09", cents: 3200, counterparty: "Garage Ouest" });
    x.expense(21, { movementId: mv, spender: lucas.personId });
    const both = await Promise.all([1, 2].map(() => x.call(lucas, "POST", "/v1/expenses/missing/upload", { files: [fixtureFile("twice-b")] })));
    expect(statuses(both)).toEqual([201, 201]);
    expect(count(`SELECT count(*) FROM pair WHERE movement_id = '${mv}'`), "one pair").toBe(1);
    expect(count(`SELECT count(*) FROM document WHERE file_name = 'twice-b.jpg'`), "one document").toBe(1);
  });

  it("a declaration signed twice at once is one declaration; the second answers 409 conflict", { timeout: T }, async () => {
    const id = x.expense(22, { movementId: x.movement(22, { entityId: x.aurore, date: "2026-11-08", cents: 2800, counterparty: "Interparking" }), spender: lucas.personId });
    const body = { what: "Parking", purpose: "Visit", whyMissing: "No ticket", signedName: "Lucas Twice" };
    const both = await Promise.all([1, 2].map(() => x.call(lucas, "POST", `/v1/expenses/${id}/declaration`, body)));
    expect(both.map((a) => `${a.status} ${(a.body as { error?: { code?: string } }).error?.code ?? ""}`).sort()).toEqual(["200 ", "409 conflict"]);
    expect(count(`SELECT count(*) FROM declaration WHERE expense_id = '${id}'`)).toBe(1);
  });

  it("an approval tapped twice at once is one approval; the second answers 409 conflict", { timeout: T }, async () => {
    const id = x.expense(23, { movementId: x.movement(23, { entityId: x.aurore, date: "2026-11-08", cents: 1900, counterparty: "Train" }), spender: lucas.personId, state: "submitted", memo: "Train" });
    const both = await Promise.all([1, 2].map(() => x.call(x.marc, "POST", `/v1/expenses/${id}/approve`, { warningsShown: [] })));
    expect(statuses(both)).toEqual([200, 409]);
    expect(count(`SELECT count(*) FROM event_log WHERE record_id = '${id}' AND action = 'approveExpense'`), "one approval in the log").toBe(1);
  });

  it("a repayment asked twice at once is one repayment", { timeout: T }, async () => {
    const mv = x.movement(24, { entityId: x.aurore, date: "2026-11-05", cents: 4000, counterparty: "Bol.com" });
    const id = x.expense(24, { movementId: mv, spender: lucas.personId, state: "submitted", memo: "Headphones" });
    const both = await Promise.all([1, 2].map(() => x.call(x.marc, "POST", `/v1/expenses/${id}/reject`, { kind: "repayment", reason: "Personal", amount: eur(4000) })));
    expect(statuses(both)).toEqual([200, 409]);
    expect(count(`SELECT count(*) FROM repayment WHERE origin_id = '${mv}'`)).toBe(1);
  });

  it("an opt-out added twice at once is one row (sent six times at once, so the race is real)", { timeout: T }, async () => {
    const all = await Promise.all([1, 2, 3, 4, 5, 6].map(() => x.call(x.marc, "POST", "/v1/mailbox-opt-outs", { email: "twice.private@gmail.com" })));
    expect(statuses(all)).toEqual([201, 201, 201, 201, 201, 201]);
    expect(count(`SELECT count(*) FROM mailbox_opt_out WHERE email = 'twice.private@gmail.com'`)).toBe(1);
  });

  it("two card runs at once make one expense and one notice per card payment", { timeout: T }, async () => {
    x.card(25, { entityId: x.aurore, last4: "2525", holder: lucas.personId });
    const mv = x.movement(25, { entityId: x.aurore, date: "2026-11-16", cents: 4500, counterparty: "Shell", reference: "card 2525" });
    await Promise.all([x.jobs("2026-11-17"), x.jobs("2026-11-17")]);
    expect(count(`SELECT count(*) FROM expense WHERE movement_id = '${mv}'`), "one expense").toBe(1);
    expect(count(`SELECT count(*) FROM notice n JOIN expense e ON n.subject_id = e.id WHERE e.movement_id = '${mv}'`), "one notice").toBe(1);
  });

  it("a phone capture sent twice (a retry) matches one expense and pairs once; its undo twice detaches once", { timeout: T }, async () => {
    const mv = x.movement(26, { entityId: x.aurore, date: "2026-11-14", cents: 1275, counterparty: "Café Lune" });
    const id = x.expense(26, { movementId: mv, spender: lucas.personId });
    const doc = "doc_svcexp0026";
    x.rig.sql(`INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, created_by, created_at) VALUES ('${doc}', '${x.aurore}', 'k/cap.jpg', 'cap.jpg', 'image/jpeg', 'camera_roll', '${lucas.personId}', now())`);
    const session = { personId: lucas.personId, organisationId: x.org, access: { role: "member", scope: { kind: "entities", entityIds: [x.aurore] } }, loneMode: false, entityIds: [x.aurore] } as Parameters<ReturnType<typeof areaPort<"expenses">>["match"]>[0]["session"];
    const input = { session, captureId: "cap_svcexp0026", documentId: doc, amount: eur(1275), date: "2026-11-14", merchant: "Café Lune" };
    const port = areaPort("expenses");
    const both = await Promise.all([port.match(input), port.match(input)]);
    expect(both, "both answers name the same expense").toEqual([{ expenseId: id, movementId: mv }, { expenseId: id, movementId: mv }]);
    expect(count(`SELECT count(*) FROM pair WHERE movement_id = '${mv}' AND document_id = '${doc}'`), "one pair").toBe(1);
    const detach = port.detach;
    expect(detach, "the expenses part registers detach").toBeDefined();
    const undo = await Promise.all([1, 2].map(() => detach!({ session, captureId: "cap_svcexp0026", documentId: doc, expenseId: id })));
    expect(undo.map((u) => u.detached).sort()).toEqual([false, true]);
    expect(count(`SELECT count(*) FROM pair WHERE movement_id = '${mv}'`)).toBe(0);
  });
});
