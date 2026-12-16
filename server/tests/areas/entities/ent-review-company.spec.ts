// The independent read of 9e5eb87c, company faults (e) and (f) and weak promises 4 and 7: one primary company,
// paying accounts that refuse what they must and read back, who may change a company, and ids of another
// organisation answering like missing ones. Demo seed of 17 Nov 2026 in a scratch database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, startRig } from "../../high-risk/rig.js";
import type { Rig } from "../../high-risk/rig.js";
import { AURORE, LUMEN, ORG, callOp, errorCode, expectStatus, lit, people, seedEntity, seedStore } from "../../high-risk/v2/books/kit.js";

let rig: Rig;
beforeAll(async () => {
  rig = await startRig({ name: "entrevc", seed: true });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
});
const CH = "CH93 0076 2011 6238 5295 7"; // published example IBANs: their checks hold
const BE = "BE71 0961 2345 6769";
const BAD = "BE00 0000 0000 0602"; // the shape of an IBAN, its checks fail
const fieldsOf = (a: { body: unknown }) => ((a.body as { error?: { fields?: Array<{ path: string }> } }).error?.fields ?? []).map((f) => f.path);
const entityRow = (id: string) => rig.sql(`SELECT trade_name, paying_accounts::text FROM entity WHERE id = ${lit(id)}`);

describe("review faults (e), (f) and promises 4, 7", () => {
  it("PAY-1 paying accounts: own accounts per allowed currency are kept and read back; the rest is refused, naming the currency", { timeout: TEST_TIMEOUT_MS }, async () => {
    const leman = seedEntity(rig, 61, "Centre Léman", [{ iban: CH, bank: "other", label: "CHF" }, { iban: BE, bank: "other", label: "EUR" }, { iban: BAD, bank: "other", label: "old" }], { homeCurrency: "CHF", country: "CH", allowedCurrencies: ["CHF", "EUR"] });
    const { marc } = await people(rig);
    const set = (body: Record<string, string>, entityId = leman) => callOp(rig, "setPayingAccounts", { who: marc, params: { entityId }, body });
    expectStatus(await set({ CHF: CH, EUR: BE }), 200, "Léman pays CHF and EUR from its own accounts");
    const read = await callOp(rig, "getEntity", { who: marc, params: { entityId: leman } });
    expect((read.body as { payingAccounts: unknown }).payingAccounts, "read back as stored").toEqual({ CHF: CH, EUR: BE });
    const usd = await set({ USD: BE });
    expect([usd.status, errorCode(usd), fieldsOf(usd)], "a currency Léman does not allow").toEqual([400, "invalid", ["USD"]]);
    const foreign = await set({ EUR: BE }, AURORE);
    expect([foreign.status, fieldsOf(foreign)], "a valid IBAN that is not the company's").toEqual([400, ["EUR"]]);
    expect(foreign.text, "refused as not the company's").toContain("not an account of");
    expect(JSON.parse(entityRow(leman)[0]?.[1] ?? "null"), "the refused writes changed nothing").toEqual({ CHF: CH, EUR: BE });
  });

  it("PAY-2 a held account is taken as it is; a typed new IBAN gets every check, its own checks first", { timeout: TEST_TIMEOUT_MS }, async () => {
    const { marc } = await people(rig);
    // The demo seed's Aurore account fails the IBAN checks on purpose (invented data): held, so it is accepted.
    const held = await callOp(rig, "setPayingAccounts", { who: marc, params: { entityId: AURORE }, body: { EUR: "BE12 3456 7890 2204" } });
    expectStatus(held, 200, "Aurore pays EUR from the account the company holds");
    expect(JSON.parse(entityRow(AURORE)[0]?.[1] ?? "null")).toEqual({ EUR: "BE12 3456 7890 2204" });
    // A typed IBAN that is not held and fails its checks: refused for its checks, before anything else is asked.
    const typed = await callOp(rig, "setPayingAccounts", { who: marc, params: { entityId: AURORE }, body: { EUR: "BE00 0000 0000 0999" } });
    expect([typed.status, errorCode(typed), fieldsOf(typed)]).toEqual([400, "invalid", ["EUR"]]);
    expect(typed.text, "the typed IBAN's checks are named").toContain("fails the IBAN checks");
    expect(JSON.parse(entityRow(AURORE)[0]?.[1] ?? "null"), "unchanged").toEqual({ EUR: "BE12 3456 7890 2204" });
  });

  it("ROLE-1 a member and an accountant may not change a company: 403, and nothing changes", { timeout: TEST_TIMEOUT_MS }, async () => {
    const { camille, accountant } = await people(rig);
    const before = entityRow(AURORE);
    for (const who of [camille, accountant]) {
      const writes = [
        await callOp(rig, "updateEntity", { who, params: { entityId: AURORE }, body: { tradeName: "Not allowed" } }),
        await callOp(rig, "setPayingAccounts", { who, params: { entityId: AURORE }, body: { EUR: "BE12 3456 7890 2204" } }),
        await callOp(rig, "moveBankAccount", { who, params: { entityId: AURORE, iban: "BE12 3456 7890 2204" }, body: { toEntityId: LUMEN, effectiveOn: "2026-11-20" } }),
        await callOp(rig, "deleteEntity", { who, params: { entityId: AURORE }, body: { confirmName: "Centre Aurore" } }),
      ];
      expect(writes.map((w) => `${w.status} ${errorCode(w)}`)).toEqual(Array(4).fill("403 not_allowed"));
    }
    expect(entityRow(AURORE), "Aurore unchanged").toEqual(before);
    expect(rig.sql(`SELECT count(*) FROM bank_account_move`)).toEqual([["0"]]);
  });

  it("SCOPE-2 another company's or organisation's ids answer like missing ones and are never changed", { timeout: TEST_TIMEOUT_MS }, async () => {
    const { camille, marc } = await people(rig);
    const same = async (label: string, a: () => Promise<{ status: number; text: string }>, b: () => Promise<{ status: number; text: string }>, id: string, missing: string) => {
      const [x, y] = [await a(), await b()];
      expect([x.status, x.text.replace(id, "X")], label).toEqual([404, y.text.replace(missing, "X")]);
    };
    await same("Camille changes Lumen", () => callOp(rig, "updateEntity", { who: camille, params: { entityId: LUMEN }, body: { tradeName: "X" } }), () => callOp(rig, "updateEntity", { who: camille, params: { entityId: "ent_entrevc9999" }, body: { tradeName: "X" } }), LUMEN, "ent_entrevc9999");
    expect(entityRow(LUMEN)[0]?.[0], "Lumen unchanged").toBe("");
    const team = rig.sql(`SELECT id FROM supplier WHERE organisation_id = 'org_team00001' ORDER BY id LIMIT 1`)[0]?.[0];
    seedStore(rig, "entity_import", { id: "eim_entrevc0001", organisationId: "org_team00001", source: "sheet", rows: [], state: "to_review", createdBy: "per_teamlead1", confirmedAt: null });
    seedStore(rig, "supplier_identity", { id: "sid_entrevc0001", organisationId: "org_team00001", supplierId: team, legalName: "Team supplier", country: "BE", vatNumber: null, address: null, ibans: null });
    for (const [op, params, body] of [["getEntityImport", { importId: "eim_entrevc0001" }, undefined], ["updateEntityImport", { importId: "eim_entrevc0001" }, { rows: [{ index: 1, name: "X" }] }], ["confirmEntityImport", { importId: "eim_entrevc0001" }, undefined]] as const) {
      await same(`Marc ${op} of another organisation`, () => callOp(rig, op, { who: marc, params, body }), () => callOp(rig, op, { who: marc, params: { importId: "eim_entrevc9999" }, body }), "eim_entrevc0001", "eim_entrevc9999");
    }
    await same("Marc updateSupplierIdentity of another organisation", () => callOp(rig, "updateSupplierIdentity", { who: marc, params: { identityId: "sid_entrevc0001" }, body: { legalName: "Mine" } }), () => callOp(rig, "updateSupplierIdentity", { who: marc, params: { identityId: "sid_entrevc9999" }, body: { legalName: "Mine" } }), "sid_entrevc0001", "sid_entrevc9999");
    expect(rig.sql(`SELECT state, rows::text FROM entity_import WHERE id = 'eim_entrevc0001'`), "import unchanged").toEqual([["to_review", "[]"]]);
    expect(rig.sql(`SELECT legal_name FROM supplier_identity WHERE id = 'sid_entrevc0001'`), "identity unchanged").toEqual([["Team supplier"]]);
  });

  it("PRIMARY-1 exactly one company is primary, and it is never deleted", { timeout: TEST_TIMEOUT_MS }, async () => {
    rig.sql(`UPDATE entity SET is_primary = true WHERE id IN ('ent_lumen001', 'ent_cobalt01')`);
    const { marc } = await people(rig);
    const list = await callOp(rig, "listEntities", { who: marc });
    const primaries = (list.body as { entities: Array<{ id: string; isPrimary: boolean }> }).entities.filter((e) => e.isPrimary).map((e) => e.id);
    const firstFlagged = rig.sql(`SELECT id FROM entity WHERE organisation_id = '${ORG}' AND is_primary ORDER BY created_at, id LIMIT 1`)[0]?.[0];
    expect(primaries, "two flags, one primary: the first created of the flagged").toEqual([firstFlagged]);
    rig.sql(`UPDATE organisation SET primary_entity_id = 'ent_lumen001' WHERE id = '${ORG}'`);
    const again = (await callOp(rig, "listEntities", { who: marc })).body as { entities: Array<{ id: string; isPrimary: boolean }> };
    expect(again.entities.filter((e) => e.isPrimary).map((e) => e.id), "the organisation's choice wins").toEqual([LUMEN]);
    const del = await callOp(rig, "deleteEntity", { who: marc, params: { entityId: LUMEN }, body: { confirmName: "Centre Lumen" } });
    expect([del.status, errorCode(del)], del.text.slice(0, 200)).toEqual([409, "conflict"]);
    expect(del.text).toContain("primary");
  });
});
