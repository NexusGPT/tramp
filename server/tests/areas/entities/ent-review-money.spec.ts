// The independent read of 9e5eb87c (plan-v2/review-svc-entities-tests.md), money faults (a) to (d): the threshold
// in the threshold's currency, matching in one currency, a pair confirmed through the original amount, and the To do
// of a person who holds only one company of a cross-company duplicate. Demo seed of 17 Nov 2026, scratch database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCrossEntityDuplicates } from "../../../src/areas/entities/jobs/cross-entity-duplicates.js";
import { openDatabase } from "../../../src/core/index.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import * as steps from "../../../src/domain/approval/steps.js";
import { runMatching } from "../../../src/usecases/run-matching.js";
import { DEMO_TODAY, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, startRig } from "../../high-risk/rig.js";
import type { Rig } from "../../high-risk/rig.js";
import { AURORE, AURORE_IBAN, LUMEN, LUMEN_IBAN, expectStatus, lit, people, seedMovement, seedStore } from "../../high-risk/v2/books/kit.js";
import { seedFxRate } from "./rates.js";

let rig: Rig;
let db: CoreDatabase;
beforeAll(async () => {
  rig = await startRig({ name: "entrevm", seed: true });
  const opened = openDatabase(rig.env, (m, e) => console.error(m, e.message));
  if (opened === null) throw new Error("the checks need the scratch database (TRAMP_DATABASE_URL)");
  db = opened;
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await db?.close?.();
  await rig?.close();
});
const job = () => ({ db, ports: rig.ports, log: () => undefined });
const time = { today: DEMO_TODAY, now: `${DEMO_TODAY}T08:00:00+01:00` };
const eur = (cents: number) => ({ cents, currency: "EUR" as const });
const doc = (id: string, total: { cents: number; currency: string }, number: string) => seedStore(rig, "document", {
  id, entityId: AURORE, source: "upload", contentType: "application/pdf", fileName: `${id}.pdf`, fileKey: `tests/entities/${id}.pdf`, createdBy: null,
  createdAt: "2026-11-12T09:00:00+01:00",
  read: { supplier: "Figma Inc.", invoiceNumber: number, total, vat: null, date: "2026-11-12", dueOn: null, reference: number, iban: null, confidence: { supplier: 0.9, total: 0.9, date: 0.9, reference: 0.9 } },
});

describe("review faults (a) to (d)", () => {
  it("STEPS-1 a foreign total is compared to the euro threshold only once converted at the bill's date; with no rate, two steps and why", { timeout: TEST_TIMEOUT_MS }, async () => {
    const threshold = eur(50000);
    seedFxRate(rig, 51, "GBP", "2026-11-10", 850_000);
    seedFxRate(rig, 52, "USD", "2026-11-10", 1_080_000);
    const { isAtOrAboveThreshold, stepsRequired, thresholdTotal } = steps;
    expect(isAtOrAboveThreshold({ cents: 45000, currency: "GBP" }, threshold), "never raw cents across two currencies").toBe(true);
    const gbp = await thresholdTotal({ total: { cents: 45000, currency: "GBP" }, issuedOn: "2026-11-10" }, "EUR");
    expect([gbp.total, gbp.rateDate, gbp.why], "£450.00 at 0.85 is €529.41").toEqual([eur(52941), "2026-11-10", null]);
    expect(stepsRequired(gbp.total, threshold, false)).toBe(2);
    const usd = await thresholdTotal({ total: { cents: 52000, currency: "USD" }, issuedOn: "2026-11-10" }, "EUR");
    expect([usd.total, stepsRequired(usd.total, threshold, false)], "$520.00 at 1.08 is €481.48: one step").toEqual([eur(48148), 1]);
    const none = await thresholdTotal({ total: { cents: 10000, currency: "CHF" }, issuedOn: "2026-10-01" }, "EUR");
    expect(none.total, "no rate: the bill keeps its own amount").toEqual({ cents: 10000, currency: "CHF" });
    expect(none.why).toMatch(/no ECB rate for CHF on 2026-10-01/);
    expect(stepsRequired(none.total, threshold, false), "never one step on a guess").toBe(2);
  });

  it("MATCH-1 the matching job never sure-pairs a $240.00 document with a €240.00 payment; through the original amount it may", { timeout: TEST_TIMEOUT_MS }, async () => {
    const plain = seedMovement(rig, { n: 951, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 24000, counterparty: "Figma Inc.", reference: "Invoice FIG-951" });
    const original = seedMovement(rig, { n: 952, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 22238, counterparty: "Figma Inc.", reference: "Invoice FIG-952" });
    const euro = seedMovement(rig, { n: 953, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 24001, counterparty: "Figma Inc.", reference: "Invoice FIG-953" });
    rig.sql(`UPDATE movement SET original_amount_cents = 24017, original_amount_currency = 'USD' WHERE id = ${lit(original)}`);
    doc("doc_entrevm0951", { cents: 24000, currency: "USD" }, "FIG-951");
    doc("doc_entrevm0952", { cents: 24017, currency: "USD" }, "FIG-952");
    doc("doc_entrevm0953", eur(24001), "FIG-953");
    await runMatching(job(), { entityId: AURORE, time });
    const sure = (mv: string) => rig.sql(`SELECT document_id FROM pair WHERE movement_id = ${lit(mv)} AND state = 'sure'`).map((r) => r[0]);
    expect(sure(plain), "same digits, two currencies: no sure pair").toEqual([]);
    expect(sure(original), "the bank's original $240.17 equals the invoice").toEqual(["doc_entrevm0952"]);
    expect(sure(euro), "control: a euro invoice of the same amount").toEqual(["doc_entrevm0953"]);
  });

  it("MATCH-2 a $240.17 invoice never sure-pairs a payment whose bank original is £240.17: the original counts only in the invoice's currency", { timeout: TEST_TIMEOUT_MS }, async () => {
    const pounds = seedMovement(rig, { n: 954, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 27500, counterparty: "Figma Inc.", reference: "Invoice FIG-954" });
    rig.sql(`UPDATE movement SET original_amount_cents = 24017, original_amount_currency = 'GBP' WHERE id = ${lit(pounds)}`);
    doc("doc_entrevm0954", { cents: 24017, currency: "USD" }, "FIG-954");
    await runMatching(job(), { entityId: AURORE, time });
    expect(rig.sql(`SELECT document_id FROM pair WHERE movement_id = ${lit(pounds)} AND state = 'sure'`), "same digits, another currency of the original").toEqual([]);
  });

  it("PAIR-1 a proposed pair of a $240.17 invoice confirms against a payment whose bank original is $240.17", { timeout: TEST_TIMEOUT_MS }, async () => {
    const mv = seedMovement(rig, { n: 961, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 22238, counterparty: "Figma Inc.", reference: null });
    rig.sql(`UPDATE movement SET original_amount_cents = 24017, original_amount_currency = 'USD' WHERE id = ${lit(mv)}`);
    doc("doc_entrevm0961", { cents: 24017, currency: "USD" }, "FIG-961");
    seedStore(rig, "pair", { id: "pair_entrevm0961", entityId: AURORE, movementId: mv, documentId: "doc_entrevm0961", rule: "equal amount and similar supplier name only", state: "uncertain", confirmedBy: null, confirmedAt: null, createdAt: "2026-11-12T10:00:00+01:00" });
    const { camille } = await people(rig);
    const ok = await rig.call("POST", "/v1/pairs/pair_entrevm0961/confirm", { token: camille.token });
    expectStatus(ok, 200, "Camille confirms the proposed pair");
    expect(rig.sql(`SELECT state FROM pair WHERE id = 'pair_entrevm0961'`)).toEqual([["confirmed"]]);
  });

  it("TODO-1 Camille, who holds Aurore and not Lumen, gets her own To do after an Aurore and Lumen pair is stored: never a 500", { timeout: TEST_TIMEOUT_MS }, async () => {
    const base = { cents: 41800, counterparty: "Imprimerie Wallonne", reference: "F-2026-311" };
    const aur = seedMovement(rig, { n: 971, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-03", ...base });
    const lum = seedMovement(rig, { n: 972, entityId: LUMEN, iban: LUMEN_IBAN, date: "2026-11-05", ...base });
    await runCrossEntityDuplicates(job(), time);
    const dup = rig.sql(`SELECT id FROM duplicate WHERE first_movement_id = ${lit(aur)} AND second_movement_id = ${lit(lum)}`)[0]?.[0];
    expect(dup, "the pair is stored").toMatch(/^dup_/);
    const { camille, marc } = await people(rig);
    const hers = await rig.call("GET", "/v1/todo", { token: camille.token });
    expectStatus(hers, 200, "Camille's To do");
    expect(hers.text, "not the cross-company row").not.toContain(dup!);
    const his = await rig.call("GET", "/v1/todo", { token: marc.token });
    expectStatus(his, 200, "Marc's To do");
    expect(his.text, "Marc holds both: the row is his").toContain(dup!);
  });
});
