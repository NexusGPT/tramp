import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COBALT, COBALT_IBAN, ORG, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, callOp, expectStatus, laneId, people, runAreaJobs, seedCoding, seedLedgerField, seedMovement, seedStore, seedV2, syncItemsOf } from "../../high-risk/v2/books/kit.js";
import type { Rig, SignedIn } from "../../high-risk/v2/books/kit.js";
import { liveAccountingPort } from "../../../src/adapters/accounting/live.js";
import type { Fetcher } from "../../../src/adapters/accounting/http.js";
import { sealCredential } from "../../../src/areas/sync/secrets.js";
import { syncRig } from "./setup.js";
import { odooApi } from "./vendors/odoo-api.js";
import { exactApi, quickbooksApi, xeroApi } from "./vendors/rest-apis.js";

// The four connectors through the REAL service, each against a FAKE of its vendor's API (no account, no sign-up, no
// network; UNPROVEN on a live software until test accounts exist). For each: the entry is pushed ONCE even
// when the software wrote it and its answer was lost (the retry finds it by its reference), in the entity's OWN company,
// and an amount in another currency keeps it (or is refused by a software that cannot hold it, never converted here).
let rig: Rig;
let marc: SignedIn;
const NOON = { today: "2026-11-17", now: "2026-11-17T12:00:00+01:00" };
const BANK_OPTION = laneId("afo", 550);
let n = 600;
beforeAll(async () => {
  ({ rig } = await syncRig("vendors"));
  seedLedgerField(rig);
  seedV2(rig, "field_option", { id: BANK_OPTION, organisationId: ORG, fieldId: laneId("af", 1), code: "550", name: "550 Bank", description: null, visible: true, externalRef: "odoo:550", entityIds: [] });
  ({ marc } = await people(rig));
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

/** Cobalt's connection to one software (Cobalt: no seeded coding, so the first push is the test's own) (the old one disconnected first): its credential sealed as the connect request seals it. */
function connect(provider: string, remoteCompanyId: string, credential: Record<string, string>, baseUrl: string | null, fetcher: Fetcher): string {
  rig.sql(`UPDATE connection SET state = 'disconnected', is_active = false WHERE kind = 'accounting' AND entity_id = '${COBALT}'`);
  rig.sql(`DELETE FROM sync_setting WHERE entity_id = '${COBALT}'`);
  const id = laneId("con", (n += 1));
  const sealed = sealCredential(credential, null);
  seedStore(rig, "connection", { id, organisationId: ORG, entityId: COBALT, kind: "accounting", provider, state: "linked", accessEndsOn: null, lastReadAt: null, label: provider, remoteCompanyId, baseUrl, isActive: true, secretCiphertext: sealed.ciphertext });
  seedV2(rig, "sync_setting", { id: laneId("sset", n), organisationId: ORG, entityId: COBALT, subjectKind: "bank_movement", enabled: true, entryKind: "journal_entry", accounts: { bank: BANK_OPTION }, journalId: "90", dateUsed: "booking", syncCurrency: "EUR", sendFiles: false, nightly: false, billsOnApproval: false });
  (rig.ports as unknown as { accounting: unknown }).accounting = liveAccountingPort(fetcher);
  return id;
}

/** One ready payment; Sync all; the software loses its first answer; Sync all again. Answers the item and the payment. */
async function syncTwiceThroughLostAnswer(dropNext: () => void, cents: number, currency: "EUR" | "USD") {
  const mv = seedMovement(rig, { n: (n += 1), entityId: COBALT, iban: COBALT_IBAN, date: "2026-11-12", cents, currency, counterparty: `Vendor test ${n}` });
  seedCoding(rig, { n, entityId: COBALT, subjectId: mv, state: "ready" });
  dropNext();
  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [COBALT] } }), 201, "Sync all");
  await runAreaJobs(rig, "sync", NOON);
  const first = syncItemsOf(rig, mv).map((s) => s.state);
  expectStatus(await callOp(rig, "startSyncRun", { who: marc, body: { entityIds: [COBALT] } }), 201, "Sync all again");
  await runAreaJobs(rig, "sync", NOON);
  return { mv, first, second: syncItemsOf(rig, mv).map((s) => s.state) };
}

describe("the connectors against fakes of their vendors' APIs", () => {
  it("Odoo: the move is written once, in company 2, and a USD payment keeps USD (amount_currency, currency_id)", { timeout: TEST_TIMEOUT_MS }, async () => {
    const odoo = odooApi({ database: "groupe", user: "sync@example.test", key: "fake-odoo-key", companies: [{ id: 1, name: "Groupe", currency: "EUR", accounts: [6120, 550] }, { id: 2, name: "Cobalt", currency: "EUR", accounts: [6120, 550] }] });
    connect("odoo", "2", { database: "groupe", user: "sync@example.test", key: "fake-odoo-key" }, "http://127.0.0.1:8069", odoo.fetcher);
    const r = await syncTwiceThroughLostAnswer(() => odoo.dropNextCreateAnswer(), 4500, "EUR");
    expect([r.first, r.second], "failed on the lost answer, then linked").toEqual([["failed"], ["synced"]]);
    const mine = odoo.moves.filter((m) => m.ref === `tramp ${r.mv}`);
    expect(mine.map((m) => [m.company_id, m.state]), "ONE move, in Cobalt's company 2, posted").toEqual([[2, "posted"]]);
    const usd = await syncTwiceThroughLostAnswer(() => undefined, 52000, "USD");
    const [move] = odoo.moves.filter((m) => m.ref === `tramp ${usd.mv}`);
    const lines = (move?.line_ids as Array<[number, number, Record<string, unknown>]>).map(([, , l]) => [l.currency_id, l.amount_currency, l.debit ?? null]);
    expect(lines, "in USD (currency 2), 520.00 each side, no euro debit invented").toEqual([[2, 520, null], [2, -520, null]]);
  });

  it("Exact Online: the entry is written once, in division 1234, and keeps USD", { timeout: TEST_TIMEOUT_MS }, async () => {
    // The account's CURRENT division (the first, 5678) is not the one picked for Cobalt (1234): the entry goes to 1234.
    const exact = exactApi({ token: "fake-exact-token", divisions: [5678, 1234] });
    connect("exact_online", "1234", { accessToken: "fake-exact-token" }, "https://start.exactonline.be", exact.fetcher);
    const r = await syncTwiceThroughLostAnswer(() => exact.dropNextWriteAnswer(), 4500, "EUR");
    expect([r.first, r.second]).toEqual([["failed"], ["synced"]]);
    expect(exact.entries.filter((e) => JSON.stringify(e).includes(r.mv)).map((e) => e.company), "ONE entry, in division 1234, not the current division 5678").toEqual(["1234"]);
    const usd = await syncTwiceThroughLostAnswer(() => undefined, 52000, "USD");
    const [entry] = exact.entries.filter((e) => JSON.stringify(e).includes(usd.mv));
    expect([entry?.Currency, (entry?.GeneralJournalEntryLines as Array<{ AmountFC: number }>).map((l) => l.AmountFC)], "USD, 520 each side").toEqual(["USD", [520, -520]]);
  });

  it("Xero: the journal is written once, in Cobalt's organisation; a USD payment fails with Xero's limit, nothing written", { timeout: TEST_TIMEOUT_MS }, async () => {
    // The grant reaches two organisations; the FIRST listed is not Cobalt's: the journal goes to the second.
    const xero = xeroApi({ token: "fake-xero-token", tenants: [{ id: "tenant-lumen", currency: "EUR" }, { id: "tenant-cobalt", currency: "EUR" }] });
    connect("xero", "tenant-cobalt", { accessToken: "fake-xero-token" }, null, xero.fetcher);
    const r = await syncTwiceThroughLostAnswer(() => xero.dropNextWriteAnswer(), 4500, "EUR");
    expect([r.first, r.second]).toEqual([["failed"], ["synced"]]);
    expect(xero.entries.filter((e) => e.Narration === `tramp ${r.mv}`).map((e) => e.company), "ONE journal, in tenant-cobalt, not the first tenant").toEqual(["tenant-cobalt"]);
    const usd = await syncTwiceThroughLostAnswer(() => undefined, 52000, "USD");
    expect(usd.second, "refused, never converted").toEqual(["failed"]);
    expect(rig.sql(`SELECT error_message FROM sync_item WHERE subject_id = '${usd.mv}'`)[0]?.[0]).toMatch(/only; this payment is in USD/);
    expect(xero.entries.filter((e) => e.Narration === `tramp ${usd.mv}`), "nothing written in Xero").toEqual([]);
    // Hygiene for the next software: the refused payment leaves Cobalt's ready rows (it would be the next first push).
    rig.sql(`UPDATE coding SET state = 'to_review' WHERE subject_id = '${usd.mv}'`);
  });

  it("QuickBooks Online: the journal entry is written once, in realm 9130, and keeps USD (CurrencyRef)", { timeout: TEST_TIMEOUT_MS }, async () => {
    const qbo = quickbooksApi({ token: "fake-qbo-token", realms: ["9130"] });
    connect("quickbooks_online", "9130", { accessToken: "fake-qbo-token" }, null, qbo.fetcher);
    const r = await syncTwiceThroughLostAnswer(() => qbo.dropNextWriteAnswer(), 4500, "EUR");
    expect([r.first, r.second]).toEqual([["failed"], ["synced"]]);
    expect(qbo.entries.filter((e) => e.PrivateNote === `tramp ${r.mv}`).map((e) => e.company), "ONE entry, in realm 9130").toEqual(["9130"]);
    const usd = await syncTwiceThroughLostAnswer(() => undefined, 52000, "USD");
    const [entry] = qbo.entries.filter((e) => e.PrivateNote === `tramp ${usd.mv}`);
    expect([(entry?.CurrencyRef as { value: string }).value, (entry?.Line as Array<{ Amount: number }>).map((l) => l.Amount)], "USD, 520.00").toEqual(["USD", [520, 520]]);
  });
});
