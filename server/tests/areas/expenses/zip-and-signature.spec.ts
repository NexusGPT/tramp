import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { money, readValues } from "../../high-risk/rig.js";
import { DB, fixtureFile, startExpensesRig } from "./expenses-rig.js";
import type { ExpRig, SignedIn } from "./expenses-rig.js";

/**
 * Two faults the first read found (plan-v2/review-svc-expenses-tests.md): the receipts ZIP must hold EVERY listed
 * expense (EXP-15), not the first page of 50; a declaration is signed with the person's own name (expenses.md:251).
 */
const T = 300_000;
const N = 53;
let x: ExpRig;
let lucas: SignedIn;
const fixtures = Object.fromEntries(Array.from({ length: N }, (_, i) => [`zip-${i}`, readValues({ supplier: `Shop ${i}`, total: money(1000 + i), date: "2026-11-10" })]));

describe.skipIf(!DB)("the receipts ZIP and the signed name", () => {
  beforeAll(async () => {
    x = await startExpensesRig("expzipname", { fixtures });
    lucas = await x.person("Lucas Archive", "member", [x.aurore]);
  }, T);
  afterAll(async () => {
    await x?.close();
  }, T);

  it(`the ZIP of ${N} listed expenses holds ${N} receipts, more than one page of the list`, { timeout: T }, async () => {
    for (let i = 0; i < N; i++) {
      const id = x.expense(100 + i, { movementId: x.movement(100 + i, { entityId: x.aurore, date: "2026-11-10", cents: 1000 + i, counterparty: `Shop ${i}` }), spender: lucas.personId });
      await x.ok(lucas, "POST", `/v1/expenses/${id}/receipts`, { file: fixtureFile(`zip-${i}`) }, 201);
    }
    const zip = await x.ok<{ files: number; link: { url: string } }>(lucas, "POST", "/v1/expenses/receipts/zip", { mine: "true" });
    const url = new URL(zip.link.url, "http://tramp.local");
    const got = await x.rig.app.inject({ method: "GET", url: `${url.pathname}${url.search}` });
    expect(got.statusCode).toBe(200);
    const bytes = got.rawPayload;
    let entries = 0;
    for (let i = 0; i + 3 < bytes.length; i++) if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x03 && bytes[i + 3] === 0x04) entries++;
    expect([zip.files, entries], "every listed expense's receipt is in the ZIP").toEqual([N, N]);
  });

  it("a declaration signed with another name is refused, and nothing is stored", { timeout: T }, async () => {
    const id = x.expense(200, { movementId: x.movement(200, { entityId: x.aurore, date: "2026-11-08", cents: 3200, counterparty: "Interparking" }), spender: lucas.personId });
    const body = { what: "Parking", purpose: "Visit", whyMissing: "No ticket", signedName: "Marc Someone" };
    const a = await x.call(lucas, "POST", `/v1/expenses/${id}/declaration`, body);
    expect(`${a.status} ${(a.body as { error?: { code?: string; fields?: unknown } }).error?.code}`).toBe("400 invalid");
    expect((a.body as { error: { fields?: unknown } }).error.fields).toEqual([{ path: "body.signedName", problem: "name differs" }]);
    expect(x.one(`SELECT count(*) FROM declaration WHERE expense_id = '${id}'`)).toBe("0");
    await x.ok(lucas, "POST", `/v1/expenses/${id}/declaration`, { ...body, signedName: "  lucas archive " });
    expect(x.one(`SELECT count(*) FROM declaration WHERE expense_id = '${id}'`), "control: his own name, any case and spacing").toBe("1");
  });

  it("a list of 2,001 expenses is refused whole for the ZIP (at most 2,000), never cut", { timeout: T }, async () => {
    const many = await x.person("Lucas Many", "member", [x.aurore]);
    const iban = x.one(`SELECT bank_accounts->0->>'iban' FROM entity WHERE id = '${x.aurore}'`);
    x.rig.sql(`INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, amount_currency, counterparty, bank_id)
      SELECT 'mv_svcexpz' || lpad(g::text, 5, '0'), '${x.aurore}', '${iban}', DATE '2026-10-01' + (g % 40), 'out', 100 + g, 'EUR', 'Kiosk', 'svcexp-zip-' || g FROM generate_series(1, 2001) g`);
    x.rig.sql(`INSERT INTO expense (id, organisation_id, entity_id, movement_id, spender_person_id, state, cleared_by_ai, changed_after_sync)
      SELECT 'exp_svcexpz' || lpad(g::text, 5, '0'), '${x.org}', '${x.aurore}', 'mv_svcexpz' || lpad(g::text, 5, '0'), '${many.personId}', 'to_complete', false, false FROM generate_series(1, 2001) g`);
    const before = x.snapshot();
    const a = await x.call(many, "POST", "/v1/expenses/receipts/zip", { mine: "true" });
    expect(`${a.status} ${(a.body as { error?: { code?: string } }).error?.code}`).toBe("400 invalid");
    expect(a.text, "the refusal says the most a ZIP holds").toContain("at most 2000 expenses");
    expect(x.snapshot(), "nothing was written").toBe(before);
    x.rig.sql(`DELETE FROM expense WHERE id = 'exp_svcexpz02001'`);
    const ok = await x.call(many, "POST", "/v1/expenses/receipts/zip", { mine: "true" });
    expect(`${ok.status} ${(ok.body as { error?: { code?: string } }).error?.code}`, "control: 2,000 pass the ceiling (they hold no receipt)").toBe("404 not_found");
  });
});
