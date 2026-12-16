import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AURORE, AURORE_IBAN, LUMEN, LUMEN_IBAN, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, expectStatus, laneId, people, portDo, runAreaJobs, seedCoding, seedLedgerField, seedMovement,
  seedOdooConnection, seedSyncSetting, seedV2, syncItemsOf,
} from "../../high-risk/v2/books/kit.js";
import type { Rig, SignedIn } from "../../high-risk/v2/books/kit.js";
import type { FakeAccountingPort } from "../../../src/adapters/accounting/fake.js";
import { seedConnection, syncRig } from "./setup.js";

// BAR 5, money (plan-v2/batch-c-brief.md; CORE-SEAMS-V2 "A read amount keeps its currency"): an amount keeps its
// currency, two currencies are never added, exact cents. BAR 6, outside people: nothing reaches a supplier, client or
// employee outside tramp without a person's tap (the sync talks only to the organisation's own software).
let rig: Rig;
let software: FakeAccountingPort;
let marc: SignedIn;
const NOON = { today: "2026-11-17", now: "2026-11-17T12:00:00+01:00" };
beforeAll(async () => {
  ({ rig, software } = await syncRig("bar56"));
  seedLedgerField(rig);
  ({ marc } = await people(rig));
  seedOdooConnection(rig, 1, AURORE, "1");
  seedSyncSetting(rig, 1, AURORE, "bank_movement", false);
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

describe("BAR-5 money", () => {
  it("BAR-5a a $520.00 payment reaches the software as 520.00 USD and its sync item stays 52000 USD cents; €1,731.39 stays 1731.39", { timeout: TEST_TIMEOUT_MS }, async () => {
    const usd = seedMovement(rig, { n: 500, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 52000, currency: "USD", counterparty: "US Vendor" });
    const eur = seedMovement(rig, { n: 501, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 173139, counterparty: "Garage Sud" });
    seedCoding(rig, { n: 500, entityId: AURORE, subjectId: usd, state: "ready" });
    seedCoding(rig, { n: 501, entityId: AURORE, subjectId: eur, state: "ready" });
    expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } }), 201, "Sync all");
    await runAreaJobs(rig, "sync", NOON);
    const [u] = (await software.syncEntries()).filter((e) => e.reference === `tramp ${usd}`);
    expect([u?.currency, u?.amount, u?.lines.map((l) => l.amount)], "in its own currency, never converted").toEqual(["USD", "520.00", ["520.00"]]);
    expect(rig.sql(`SELECT amount_cents::text, amount_currency FROM sync_item WHERE subject_id = '${usd}'`)[0], "the item keeps USD").toEqual(["52000", "USD"]);
    const [e] = (await software.syncEntries()).filter((x) => x.reference === `tramp ${eur}`);
    expect(e?.amount, "€1,731.39 is never 1731.40").toBe("1731.39");
    expect(rig.sql(`SELECT amount_cents::text FROM sync_item WHERE subject_id = '${eur}'`)[0]?.[0], "exact cents").toBe("173139");
  });

  it("BAR-5b a payment whose split lines are in two currencies is skipped with its reason, never summed, never sent", { timeout: TEST_TIMEOUT_MS }, async () => {
    const mixed = seedMovement(rig, { n: 510, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-13", cents: 3000, counterparty: "Mixed lines" });
    const lines: Array<[number, number, "EUR" | "USD"]> = [[1, 1000, "USD"], [2, 2000, "EUR"]];
    for (const [i, cents, currency] of lines) {
      seedV2(rig, "movement_line", { id: laneId("mvl", 510 + i), organisationId: ORG, movementId: mixed, amount: { cents, currency }, memo: `line ${i}`, position: i });
      seedCoding(rig, { n: 510 + i, entityId: AURORE, subjectType: "movement_line", subjectId: laneId("mvl", 510 + i), state: "ready" });
    }
    await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } });
    await runAreaJobs(rig, "sync", NOON);
    expect(syncItemsOf(rig, mixed).map((s) => s.state), "skipped").toEqual(["skipped"]);
    expect(rig.sql(`SELECT error_message FROM sync_item WHERE subject_id = '${mixed}'`)[0]?.[0], "with its reason").toBe("The lines are not all in EUR");
    expect((await software.syncEntries()).filter((x) => x.reference === `tramp ${mixed}`), "nothing sent").toEqual([]);
  });

  it("BAR-5c an export of EUR and USD rows gives one total per currency, never one sum", { timeout: TEST_TIMEOUT_MS }, async () => {
    seedConnection(rig, { id: laneId("con", 55), entityId: LUMEN, provider: "file", remoteCompanyId: null });
    const rows: Array<[number, number, "EUR" | "USD"]> = [[520, 10000, "EUR"], [521, 2500, "USD"], [522, 1, "EUR"]];
    const ids = rows.map(([n, cents, currency]) => seedMovement(rig, { n, entityId: LUMEN, iban: LUMEN_IBAN, date: "2026-11-03", cents, currency, counterparty: `Row ${n}` }));
    ids.forEach((mv, i) => seedCoding(rig, { n: rows[i]![0], entityId: LUMEN, subjectId: mv, state: "ready" }));
    const exp = await callOp(rig, "exportItems", { who: marc, body: { entityId: LUMEN, subjectKind: "bank_movement", itemIds: ids, allReady: false, layoutId: null, choice: "just_download" } });
    expectStatus(exp, 200, "the export");
    expect((exp.body as { totals: unknown }).totals, "two totals in their own currencies").toEqual([{ cents: 10001, currency: "EUR" }, { cents: 2500, currency: "USD" }]);
  });
});

describe("BAR-5 money, minor units", () => {
  it("BAR-5d a ¥1,000 payment reaches the software as 1000 JPY (the yen has no decimals), never 10.00", { timeout: TEST_TIMEOUT_MS }, async () => {
    const jpy = seedMovement(rig, { n: 540, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-12", cents: 1000, currency: "JPY", counterparty: "Tokyo Vendor" });
    seedCoding(rig, { n: 540, entityId: AURORE, subjectId: jpy, state: "ready" });
    expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } }), 201, "Sync all");
    await runAreaJobs(rig, "sync", NOON);
    const [e] = (await software.syncEntries()).filter((x) => x.reference === `tramp ${jpy}`);
    expect([e?.currency, e?.amount, e?.lines.map((l) => l.amount)], "¥1,000 as 1000, with no decimals").toEqual(["JPY", "1000", ["1000"]]);
    expect(rig.sql(`SELECT amount_cents::text, amount_currency FROM sync_item WHERE subject_id = '${jpy}'`)[0], "1000 yen, the minor unit of the yen").toEqual(["1000", "JPY"]);
  });
});

describe("BAR-6 outside people", () => {
  it("BAR-6 sync runs, a supplier edit read from the software, an export and the nightly run send nothing to any person", { timeout: TEST_TIMEOUT_MS }, async () => {
    const mail = (await rig.ports.mail.sent()).length;
    const codes = (await rig.ports.sender.sent()).length;
    const pushes = (await rig.ports.push.sent()).length;
    const con = laneId("con", 1);
    await portDo(rig, "accounting", "setRemoteSupplier", { connectionId: con, name: "Delvaux Transport", iban: "BE71 0961 2345 6769", email: "compta@delvaux-transport.example" });
    expectStatus(await callOp(rig, "refreshAccountingFields", { who: marc, params: { connectionId: con } }), 200, "refresh");
    const mv = seedMovement(rig, { n: 530, entityId: AURORE, iban: AURORE_IBAN, date: "2026-11-14", cents: 990, counterparty: "Delvaux Transport" });
    seedCoding(rig, { n: 530, entityId: AURORE, subjectId: mv, state: "ready" });
    await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [AURORE] } });
    await runAreaJobs(rig, "sync", NOON);
    await runAreaJobs(rig, "sync", { today: "2026-11-18", now: "2026-11-18T00:00:00+01:00" });
    expect(syncItemsOf(rig, mv).map((s) => s.state), "control: the payment synced").toEqual(["synced"]);
    expect(rig.sql(`SELECT count(*) FROM supplier_change WHERE source = 'accounting' AND state = 'pending'`)[0]?.[0], "control: the IBAN change waits").not.toBe("0");
    expect((await rig.ports.mail.sent()).length, "no mail to a supplier").toBe(mail);
    expect((await rig.ports.sender.sent()).length, "no code to anyone").toBe(codes);
    expect((await rig.ports.push.sent()).length, "no phone notice").toBe(pushes);
  });
});
