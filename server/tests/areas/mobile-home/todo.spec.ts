import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { registerTodoProvider } from "../../../src/ports/index.js";
import { postgresAvailable } from "../../fixtures/contract/local-postgres.js";
import { CAMILLE, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, startRig, type Rig, type SignedIn } from "../../high-risk/rig.js";
import { body, cell } from "./helpers.js";

/**
 * svc-entities' real waitingRows prices every row (072, 073 run on it, with a stored ECB rate or none). ONE stand-in is
 * left, for 076 only: a left-out row that does not say its own amount, which the real waitingRows never gives (it
 * always keeps a foreign row's own amount); list-todo still must not invent one. Off (null) for every other test.
 */
const stand = vi.hoisted(() => ({ bill: null as null | { id: string } }));
vi.mock("../../../src/usecases/summarise-entity.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../../src/usecases/summarise-entity.js")>();
  return {
    ...real,
    waitingRows: async (...args: Parameters<typeof real.waitingRows>) => {
      const rows = await real.waitingRows(...args);
      const b = stand.bill;
      if (b === null) return rows;
      return rows.map((r) => (r.kind === "bill" && r.recordId === b.id ? { ...r, cents: 0, ownAmount: null, leftOut: true, rateDate: null } : r));
    },
  };
});

/**
 * SPEC SOURCE: docs/spec/mobile-app.md APP-03, I1 ("A kind whose owner part fails shows Could not load <card> and the
 * other cards still show"), 4.2 and section 9 rows 7 and 8 (Home shows no row of another person). The providers here
 * are stand-ins of the owner areas: one fails, one is careless and hands the same row to every caller.
 */
let rig: Rig;
let camille: SignedIn;
let marc: SignedIn;
type Card = { card: string; count: number; total: unknown; rows: Array<{ subjectId: string }> };
const todo = async (who: SignedIn) => body(await rig.call("GET", "/v1/todo", { token: who.token }));

beforeAll(async () => {
  rig = await startRig({ name: "mhtodo", seed: true });
  [camille, marc] = [await rig.signIn(CAMILLE), await rig.signIn(MARC)];
}, RIG_TIMEOUT_MS);
afterAll(async () => rig?.close(), RIG_TIMEOUT_MS);

describe("GET /v1/todo with the areas' rows", () => {
  it("SVC-MOBILE-HOME-070 APP-03: the areas' rows join new fields, a failing area is named, version 1's fields are unchanged; a row for Camille never reaches Marc", async () => {
    const [camilleBefore, marcBefore] = [await todo(camille), await todo(marc)];
    expect(["areaCards" in camilleBefore, "areaCards" in marcBefore], "no area row: version 1's answer exactly").toEqual([false, false]);
    const offs = [
      // registered FIRST, so a merge that stops at the first failing area would lose the next one
      registerTodoProvider("failing", { rowsFor: async () => { throw new Error("the failing area is down"); } }),
      // careless: the same row to every caller, marked for Camille
      registerTodoProvider("approvals", { rowsFor: async () => [{ kind: "approval", ownerArea: "approvals", forPersonId: "per_camille1", entityId: "ent_aurore01", subjectType: "pay_back", subjectId: "pb_brico121101", title: "Brico Namur · Inès", amount: { cents: 4680, currency: "EUR" }, dueOn: null, late: false, subjectOwnerPersonId: "per_ines01" }] }),
    ];
    try {
      const after = await todo(camille);
      expect([after.cards, after.items, after.waiting]).toEqual([camilleBefore.cards, camilleBefore.items, camilleBefore.waiting]);
      const cards = after.areaCards as Card[];
      expect(cards.map((c) => [c.card, c.count])).toEqual([["to_approve", 1], ["mine_to_complete", 0], ["tasks", 0]]);
      expect([cards[0]?.rows[0]?.subjectId, cards[0]?.total]).toEqual(["pb_brico121101", { cents: 4680, currency: "EUR" }]);
      expect(after.unavailableKinds).toEqual(["failing"]);
      const marcs = (await todo(marc)).areaCards as Card[] | undefined;
      expect((marcs ?? []).flatMap((c) => c.rows).map((r) => r.subjectId), "Camille's row never reaches Marc").toEqual([]);
    } finally {
      offs.forEach((f) => f());
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-076 a no-rate bill whose row does not say its own amount is never shown with a made-up figure: listed with its own amount unknown (null), never €0.00", async () => {
    await withForeignBill("ISK", async (id, waitingWithout) => {
      const noRate = await todo(camille);
      expect((noRate.items as Item[]).some((i) => i.billId === id), "not an item").toBe(false);
      expect(noRate.foreignBills, "own amount unknown, never { cents: 0, currency: 'EUR' }").toEqual([{ billId: id, own: null, euro: null, rateDate: null }]);
      expect((noRate.waiting as { total: { cents: number } }).total.cents, "out of every euro total").toBe(waitingWithout);
    }, true);
  }, TEST_TIMEOUT_MS);

  const areaRow = (over: Record<string, unknown>) => ({ kind: "close_task", ownerArea: "close", subjectType: "close_task", title: "Close November", amount: null, dueOn: null, late: false, ...over });
  const shown = (answer: Record<string, unknown>) => ((answer.areaCards as Card[] | undefined) ?? []).flatMap((c) => c.rows).map((r) => r.subjectId).sort();

  it("SVC-MOBILE-HOME-074 a provider row that names nobody is never shown to every caller: it is refused and its kind shows Could not load", async () => {
    const off = registerTodoProvider("close", { rowsFor: async () => [areaRow({ subjectId: "ct_nobody0001", entityId: "ent_aurore01" })] });
    try {
      const [c, m] = [await todo(camille), await todo(marc)];
      expect([shown(c), shown(m)], "neither Camille nor Marc sees a row that names no person").toEqual([[], []]);
      expect([c.unavailableKinds, m.unavailableKinds], "the refusal is said, never hidden").toEqual([["close_task"], ["close_task"]]);
    } finally {
      off();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-075 section 9 'Home shows a row of another entity': Camille (Aurore only) never sees a Lumen close task or supplier change; Marc's entity chip keeps only its company", async () => {
    const off = registerTodoProvider("close", {
      rowsFor: async ({ session }) => [
        areaRow({ forPersonId: session.personId, entityId: "ent_lumen001", subjectId: "ct_lumen202611", title: "Close November · Lumen" }),
        areaRow({ kind: "supplier_change", ownerArea: "suppliers", subjectType: "supplier", forPersonId: session.personId, entityId: "ent_lumen001", subjectId: "sup_lumenbank1", title: "New IBAN · Lumen supplier" }),
        areaRow({ forPersonId: session.personId, entityId: "ent_aurore01", subjectId: "ct_aurore20261", title: "Close November · Aurore" }),
      ],
    });
    try {
      const c = await todo(camille);
      expect(shown(c), "only the Aurore row").toEqual(["ct_aurore20261"]);
      expect(JSON.stringify(c.areaCards)).not.toMatch(/lumen/i);
      expect(shown(await todo(marc)), "Marc holds both companies").toEqual(["ct_aurore20261", "ct_lumen202611", "sup_lumenbank1"]);
      const chip = body(await rig.call("GET", "/v1/todo?entityId=ent_aurore01", { token: marc.token }));
      expect(shown(chip), "the Aurore chip keeps Aurore's row only").toEqual(["ct_aurore20261"]);
    } finally {
      off();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-071 version 1's To do guard (api-entities ENT-001) cannot skip here: with a database configured, its local Postgres tools are present", () => {
    if (process.env.TRAMP_DATABASE_URL) expect(postgresAvailable(), "initdb, pg_ctl, psql and openssl: without them ENT-001 skips").toBe(true);
    else expect(process.env.TRAMP_DATABASE_URL, "these tests need TRAMP_DATABASE_URL").toBeDefined();
  });

  type Item = { kind: string; billId?: string; step?: number; stepsTotal?: number; amount: { cents: number; currency: string }; original?: unknown };
  /**
   * Camille's bill at its first step made a 52000-cent bill of 12 Nov 2026 in `currency` for the test, put back after
   * it. USD gets a stored ECB rate of that day (1.08 USD per euro); ISK has none in the seed, so it stays unconverted.
   */
  async function withForeignBill(currency: "USD" | "ISK", check: (id: string, waitingWithout: number) => Promise<void>, standIn = false): Promise<void> {
    const before = await todo(camille);
    const bill = (before.items as Item[]).find((i) => i.kind === "bill" && i.step === 1);
    expect(bill, "Camille's To do holds a bill at its first step (demo seed)").toBeDefined();
    const id = String(bill?.billId);
    const threshold = Number(cell(rig, `SELECT e.approval_threshold_cents FROM bill b JOIN entity e ON e.id = b.entity_id WHERE b.id = '${id}'`));
    expect([threshold > 48148, threshold <= 52000], "the test needs a threshold between €481.48 and 52000 cents").toEqual([true, true]);
    const was = rig.sql(`SELECT total_cents, total_currency, coalesce(to_char(issued_on, 'YYYY-MM-DD'), '') FROM bill WHERE id = '${id}'`)[0] ?? [];
    rig.sql(`UPDATE bill SET total_cents = 52000, total_currency = '${currency}', issued_on = DATE '2026-11-12' WHERE id = '${id}'`);
    if (currency === "USD") rig.sql(`INSERT INTO fx_rate (id, currency, rate_date, per_euro_micros, per_euro_currency, per_euro_per, source, read_at) VALUES ('fxr_mhtodo1112', 'USD', DATE '2026-11-12', 1080000, 'USD', 'euro', 'ecb', TIMESTAMPTZ '2026-11-12T16:00:00+01:00')`);
    expect(cell(rig, `SELECT count(*) FROM fx_rate WHERE currency = 'ISK'`), "no ISK rate in the seed").toBe("0");
    try {
      if (standIn) stand.bill = { id };
      await check(id, (before.waiting as { total: { cents: number } }).total.cents - (bill?.amount.cents ?? 0));
    } finally {
      stand.bill = null;
      rig.sql(`DELETE FROM fx_rate WHERE id = 'fxr_mhtodo1112'`);
      rig.sql(`UPDATE bill SET total_cents = ${Number(was[0])}, total_currency = '${String(was[1])}', issued_on = ${was[2] ? `DATE '${String(was[2])}'` : "NULL"} WHERE id = '${id}'`);
    }
  }

  it("SVC-MOBILE-HOME-072 a USD bill converted at the stored ECB rate of its date: the item shows the euro value, its steps follow it, its own amount rides beside it", async () => {
    await withForeignBill("USD", async (id, waitingWithout) => {
      const after = await todo(camille);
      const item = (after.items as Item[]).find((i) => i.billId === id);
      expect(item?.amount, "the euro value, never the dollar figure as euros").toEqual({ cents: 48148, currency: "EUR" });
      expect(item?.stepsTotal, "€481.48 is under the threshold: one step, not the two that 52000 'cents' would give").toBe(1);
      expect(item?.original, "its own amount and the rate date, beside the euro value").toEqual({ amount: { cents: 52000, currency: "USD" }, rateDate: "2026-11-12" });
      expect(["foreignBills" in after, (after.waiting as { total: { cents: number } }).total.cents]).toEqual([false, waitingWithout + 48148]);
    });
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-073 a bill in a currency with no ECB rate (ISK): no item (never €0.00), out of every euro total, listed in foreignBills with its own amount", async () => {
    await withForeignBill("ISK", async (id, waitingWithout) => {
      const noRate = await todo(camille);
      expect((noRate.items as Item[]).some((i) => i.billId === id), "no rate: not an item").toBe(false);
      expect((noRate.items as Item[]).some((i) => i.kind === "bill" && i.amount.cents === 0), "never a €0.00 bill").toBe(false);
      expect(noRate.foreignBills).toEqual([{ billId: id, own: { cents: 52000, currency: "ISK" }, euro: null, rateDate: null }]);
      expect((noRate.waiting as { total: { cents: number } }).total.cents, "out of every euro total").toBe(waitingWithout);
      const card = (noRate.cards as Array<{ kind: string; total: { cents: number } }>).find((c) => c.kind === "bill");
      expect((noRate.items as Item[]).filter((i) => i.kind === "bill").reduce((s, i) => s + i.amount.cents, 0), "the bill card's total holds euro items only").toBe(card?.total.cents);
    });
  }, TEST_TIMEOUT_MS);
});
