// The P1 rows of docs/spec/multi-entity.md section 3 that this part serves over HTTP (server/src/routes/v2-entities.ts),
// on the served service with the demo seed of 17 Nov 2026 in a scratch database (TRAMP_DATABASE_URL names the server).
import { V2 } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, startRig } from "../../high-risk/rig.js";
import type { Rig } from "../../high-risk/rig.js";
import { AURORE, ORG, callOp, countOf, errorCode, expectStatus, people } from "../../high-risk/v2/books/kit.js";
import { seedFxRate } from "./rates.js";

let rig: Rig;
beforeAll(async () => {
  rig = await startRig({ name: "entp1", seed: true });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
});

const money = (cents: number, currency: string) => JSON.stringify({ cents, currency });
interface Converted { amount: { cents: number; currency: string }; rateId: string | null; rateDate: string | null; rateLabel: string | null }

describe("multi-entity P1 rows, served", () => {
  it("ENT-01 after adding Centre Léman, Entities shows 4 rows and the Group entry stays", { timeout: TEST_TIMEOUT_MS }, async () => {
    const { marc } = await people(rig);
    expectStatus(await rig.call("POST", "/v1/organisation/entities", { token: marc.token, body: { name: "Centre Léman", mailbox: null } }), 201, "Marc adds Léman (version 1 addEntity)");
    const list = await callOp(rig, "listEntities", { who: marc });
    expectStatus(list, 200, "Marc lists the entities");
    const body = list.body as { entities: Array<{ id: string; name: string }>; groupShown: boolean };
    expect(body.entities.length, "Aurore, Lumen, Cobalt and Léman").toBe(4);
    expect(body.entities.length).toBe(countOf(rig, `SELECT count(*) FROM entity WHERE organisation_id = '${ORG}'`));
    expect(body.entities.map((e) => e.name)).toContain("Centre Léman");
    expect(body.groupShown, "the Group menu entry stays").toBe(true);
  });

  it("ENT-02 a Belgian VAT number with a wrong check number is refused, field vatNumber named", { timeout: TEST_TIMEOUT_MS }, async () => {
    const { marc } = await people(rig);
    const wrong = await callOp(rig, "updateEntity", { who: marc, params: { entityId: AURORE }, body: { vatNumber: "BE0123456748" } });
    expect(wrong.status, wrong.text.slice(0, 300)).toBe(400);
    expect(errorCode(wrong)).toBe("invalid");
    const fields = (wrong.body as { error: { fields?: Array<{ path: string }> } }).error.fields ?? [];
    expect(fields.map((f) => f.path), "the field is named").toContain("vatNumber");
    const right = await callOp(rig, "updateEntity", { who: marc, params: { entityId: AURORE }, body: { vatNumber: "BE0123456749" } });
    expectStatus(right, 200, "control: the right check number is kept");
    expect(rig.sql(`SELECT vat_number FROM entity WHERE id = '${AURORE}'`), "stored without dots or spaces").toEqual([["BE0123456749"]]);
  });

  it("ENT-18 ¥12,000 is 12000 minor units and converts; a sum of EUR and CHF is refused", { timeout: TEST_TIMEOUT_MS }, async () => {
    seedFxRate(rig, 31, "JPY", "2026-11-12", 162_500_000);
    const { marc } = await people(rig);
    const conv = await callOp(rig, "convertAmount", { who: marc, query: { amount: money(12000, "JPY"), to: "EUR", date: "2026-11-12" } });
    expectStatus(conv, 200, "¥12,000 to euros");
    expect((conv.body as Converted).amount, "12000 yen / 162.5 = €73.85").toEqual({ cents: 7385, currency: "EUR" });
    expect(V2.formatMoney({ cents: 12000, currency: "JPY" }, "en-US")).toBe("¥12,000");
    expect(() => V2.sumMoney([{ cents: 100, currency: "EUR" }, { cents: 100, currency: "CHF" }]), "the money helper refuses").toThrow(/two currencies/);
    const bad = await callOp(rig, "convertAmount", { who: marc, query: { amount: JSON.stringify({ cents: 12.5, currency: "JPY" }), to: "EUR", date: "2026-11-12" } });
    expect(bad.status, "control: a part of a yen is refused").toBe(400);
  });

  it("ENT-19 CHF 100.00 dated Sunday 15 Nov uses the rate of Friday 13 Nov and says rate of 13 Nov", { timeout: TEST_TIMEOUT_MS }, async () => {
    const friday = seedFxRate(rig, 32, "CHF", "2026-11-13", 931_200);
    const { marc } = await people(rig);
    const conv = await callOp(rig, "convertAmount", { who: marc, query: { amount: money(10000, "CHF"), to: "EUR", date: "2026-11-15" } });
    expectStatus(conv, 200, "CHF 100 on a Sunday");
    const c = conv.body as Converted;
    expect(c.amount).toEqual({ cents: 10739, currency: "EUR" });
    expect([c.rateId, c.rateDate, c.rateLabel]).toEqual([friday, "2026-11-13", "rate of 13 Nov"]);
    const far = await callOp(rig, "convertAmount", { who: marc, query: { amount: money(10000, "CHF"), to: "EUR", date: "2026-11-25" } });
    expect(far.status, "control: 12 days after the last rate is beyond the 7-day look-back").toBe(409);
    expect(far.text).toContain("rate unavailable");
  });
});
