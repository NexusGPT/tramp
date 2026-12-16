// The entities area's jobs and the scope of its own path ids, on the demo seed of 17 Nov 2026 (scratch database).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TEST_RATES, createEcbPort } from "../../../src/adapters/ecb/index.js";
import { runBuyerRouting } from "../../../src/areas/entities/jobs/buyer-routing.js";
import { runCrossEntityDuplicates } from "../../../src/areas/entities/jobs/cross-entity-duplicates.js";
import { runEcbRates } from "../../../src/areas/entities/jobs/ecb-rates.js";
import { openDatabase } from "../../../src/core/index.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import type { JobContext } from "../../../src/jobs/context.js";
import { DEMO_TODAY, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, startRig } from "../../high-risk/rig.js";
import type { Rig } from "../../high-risk/rig.js";
import { AURORE, COBALT, LUMEN, callOp, countOf, expectStatus, people, seedMovement, seedStore } from "../../high-risk/v2/books/kit.js";

let rig: Rig;
let db: CoreDatabase;
const logs: string[] = [];
beforeAll(async () => {
  rig = await startRig({ name: "entjobs", seed: true });
  const opened = openDatabase(rig.env, (m, e) => console.error(m, e.message));
  if (opened === null) throw new Error("the jobs need the scratch database (TRAMP_DATABASE_URL)");
  db = opened;
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await db?.close?.();
  await rig?.close();
});

const ctxWith = (extra: object = {}): JobContext => ({ db, ports: { ...rig.ports, ...extra }, log: (level, event, fields) => logs.push(`${level} ${event} ${JSON.stringify(fields)}`) });
const at = (time: string) => ({ today: DEMO_TODAY, now: `${DEMO_TODAY}T${time}:00+01:00` });

describe("entities jobs", () => {
  it("ENT-RATES-1 the ECB job stores each missing rate once and its request carries a date and currency codes only", { timeout: TEST_TIMEOUT_MS }, async () => {
    const due = "2026-11-16"; // Tuesday 17 Nov before 17:00: the working day before
    const held = new Set(rig.sql(`SELECT currency FROM fx_rate WHERE rate_date = '${due}'`).map((r) => r[0]!));
    const expected = TEST_RATES.filter((r) => !held.has(r.currency)).map((r) => r.currency).sort();
    expect(await runEcbRates(ctxWith(), at("16:30")), "the service's own fake answers no invented rate").toEqual({ stored: 0, asked: true });
    const ecb = createEcbPort("fake", { rates: TEST_RATES });
    expect(await runEcbRates(ctxWith({ ecb }), at("16:30"))).toEqual({ stored: expected.length, asked: true });
    expect(rig.sql(`SELECT currency FROM fx_rate WHERE rate_date = '${due}' AND read_at = '${DEMO_TODAY}T16:30:00+01:00' ORDER BY 1`).map((r) => r[0])).toEqual(expected);
    expect(await runEcbRates(ctxWith({ ecb }), at("16:45")), "safe to run twice: the unique key keeps one rate a day").toEqual({ stored: 0, asked: true });
    const asked = await ecb.recorded();
    expect(asked.length).toBe(2);
    expect(Object.keys(asked[0]!).sort(), "a date and currency codes, nothing else").toEqual(["currencies", "date"]);
    expect(asked[0]!.date).toBe(due);
    const sent = JSON.stringify(asked);
    for (const word of ["Groupe Aurore", "Centre", "org_demogroup", AURORE, "173140", "1731.40"]) expect(sent, `no ${word} in an ECB request`).not.toContain(word);
  });

  it("ENT-RATES-2 the fake records the whole request it is sent, and a rate is stored under its own publication date", { timeout: TEST_TIMEOUT_MS }, async () => {
    const probe = createEcbPort("fake");
    const request = { date: "2026-11-16", currencies: ["GBP"], organisation: "Groupe Aurore" };
    await probe.ratesOn(request);
    expect(await probe.recorded(), "an extra field is kept, so a check can see it").toEqual([request]);
    rig.sql(`DELETE FROM fx_rate WHERE currency = 'NOK'`);
    const friday = createEcbPort("fake", { rates: [{ currency: "NOK", rateMicros: 11_500_000, date: "2026-11-13" }] });
    await runEcbRates(ctxWith({ ecb: friday }), at("16:30"));
    expect(rig.sql(`SELECT to_char(rate_date, 'YYYY-MM-DD') FROM fx_rate WHERE currency = 'NOK'`), "13 Nov, never the due day 16 Nov").toEqual([["2026-11-13"]]);
  });

  it("ENT-ROUTE-1 an invoice to Lumen read in Aurore's mailbox moves to Lumen, once, with an event row", { timeout: TEST_TIMEOUT_MS }, async () => {
    const doc = (id: string, buyer: string) => seedStore(rig, "document", {
      id, entityId: AURORE, source: "mailbox", contentType: "application/pdf", fileName: `${id}.pdf`, fileKey: `tests/entities/${id}.pdf`, createdBy: null,
      createdAt: "2026-11-16T07:40:00+01:00", read: { supplier: "Imprimerie Wallonne", invoiceNumber: "F-2026-311", total: { cents: 41800, currency: "EUR" }, buyer },
    });
    doc("doc_entjobs0001", "Centre Lumen");
    doc("doc_entjobs0002", "Centre Aurore");
    doc("doc_entjobs0003", "Somebody Else SA");
    const r = await runBuyerRouting(ctxWith(), at("08:00"));
    expect(r.moved).toEqual(["doc_entjobs0001"]);
    expect(rig.sql(`SELECT id, entity_id FROM document WHERE id LIKE 'doc_entjobs%' ORDER BY id`)).toEqual([["doc_entjobs0001", LUMEN], ["doc_entjobs0002", AURORE], ["doc_entjobs0003", AURORE]]);
    expect(countOf(rig, `SELECT count(*) FROM event_log WHERE record_id = 'doc_entjobs0001' AND action = 'job.entities.buyer_routing'`)).toBe(1);
    expect((await runBuyerRouting(ctxWith(), at("09:00"))).moved, "safe to run twice").toEqual([]);
  });

  it("ENT-DUP-1 one invoice paid by Lumen and Cobalt is stored once as one duplicate naming both entities", { timeout: TEST_TIMEOUT_MS }, async () => {
    const base = { cents: 41800, counterparty: "Imprimerie Wallonne", reference: "F-2026-311" };
    seedMovement(rig, { n: 801, entityId: LUMEN, iban: "BE68 7700 0000 5530", date: "2026-11-05", ...base });
    seedMovement(rig, { n: 802, entityId: COBALT, iban: "BE90 7300 0000 7781", date: "2026-11-09", ...base });
    const r = await runCrossEntityDuplicates(ctxWith(), at("08:00"));
    expect(r.found, "the pair across Lumen and Cobalt").toBeGreaterThanOrEqual(1);
    const rows = rig.sql(`SELECT entity_id, second_entity_id FROM duplicate WHERE first_movement_id LIKE '%0801' AND second_movement_id LIKE '%0802'`);
    expect(rows, "one row: the first payment's entity, then the second's").toEqual([[LUMEN, COBALT]]);
    expect((await runCrossEntityDuplicates(ctxWith(), at("09:00"))).stored, "safe to run twice").toBe(0);
  });

  it("ENT-VAT-1 a VAT amount read but no share set states no recoverable figure; the share set states it, half up", { timeout: TEST_TIMEOUT_MS }, async () => {
    const { marc } = await people(rig);
    seedStore(rig, "document", {
      id: "doc_entjobs0010", entityId: AURORE, source: "photo", contentType: "image/jpeg", fileName: "receipt.jpg", fileKey: "tests/entities/receipt.jpg", createdBy: null,
      createdAt: "2026-11-16T12:40:00+01:00", read: { supplier: "Test Lunch", total: { cents: 21460, currency: "EUR" }, vat: { cents: 3725, currency: "EUR" }, category: "business_meals" },
    });
    const first = await callOp(rig, "runVatCheck", { who: marc, params: { documentId: "doc_entjobs0010" } });
    expectStatus(first, 200, "the check runs with no AI key");
    expect(first.body).toMatchObject({ recoverable: null, source: "rule" });
    expect(first.text).toContain("set the recoverable share for BE");
    expectStatus(await callOp(rig, "putCountryRules", { who: marc, params: { country: "BE" }, body: { recoverableShares: [{ category: "business_meals", basisPoints: 5000 }] } }), 200, "half recoverable");
    const second = await callOp(rig, "runVatCheck", { who: marc, params: { documentId: "doc_entjobs0010" } });
    expect(second.body, "€37.25 × 50% = €18.625, half up €18.63").toMatchObject({ recoverable: { cents: 1863, currency: "EUR" } });
    const rules = await callOp(rig, "listCountryRules", { who: marc });
    expect(rules.text, "the typed figure carries its typer and date").toMatch(/set by per_marc0001 on 2026-11-17/);
  });

  it("ENT-SCOPE-1 a VAT check of Lumen answers Camille like a missing one", { timeout: TEST_TIMEOUT_MS }, async () => {
    const { marc, camille } = await people(rig);
    const lumenDoc = rig.sql(`SELECT id FROM document WHERE entity_id = '${LUMEN}' ORDER BY id LIMIT 1`)[0]![0]!;
    const check = await callOp(rig, "runVatCheck", { who: marc, params: { documentId: lumenDoc } });
    expectStatus(check, 200, "Marc checks a Lumen document");
    const id = (check.body as { id: string }).id;
    const hers = await callOp(rig, "correctVatCheck", { who: camille, params: { vatCheckId: id }, body: { notRecoverable: true } });
    const missing = await callOp(rig, "correctVatCheck", { who: camille, params: { vatCheckId: "vck_entjobs9999" }, body: { notRecoverable: true } });
    expect([hers.status, hers.text.replace(id, "X")]).toEqual([missing.status, missing.text.replace("vck_entjobs9999", "X")]);
    expect(hers.status).toBe(404);
  });
});
