import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectRefused, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { CAMILLE, DB, DELVAUX, expectNewestFirst, firstId, insertEvent, LUMEN, MARC, SOFIA, startActivityRig } from "./activity-rig.js";
import type { ActivityEvent, ActivityRig } from "./activity-rig.js";

/**
 * SEC-24 (security-roles.md section 3): "Filters by actor, affected person, kind, entity, dates, words, 'acted on own
 * item' · The view 'Supplier bank changes' lists only events of kind supplier.bank_account_changed". Saving the filter
 * as a view is dashboards.md's saved_view (svc-reports), not this part. Own rig; the rows below, on two days, are
 * written in beforeAll, so each test runs alone or in any order.
 */
const T = { timeout: TEST_TIMEOUT_MS };
let a: ActivityRig;
const ids = (events: readonly ActivityEvent[]) => events.map((e) => e.id);
beforeAll(async () => {
  if (!DB) return;
  a = await startActivityRig("sec24filters", ["marc"]);
  const camilleDoc = firstId(a.rig, `SELECT id FROM document WHERE created_by = '${CAMILLE}' ORDER BY id LIMIT 1`, "doc");
  const lumenBill = firstId(a.rig, `SELECT id FROM bill WHERE entity_id = '${LUMEN}' ORDER BY id LIMIT 1`, "bill");
  const rows: Array<[string, string, string, string, string, Record<string, unknown>?]> = [
    ["evt_camille0001", CAMILLE, "correctBill", DELVAUX, "2026-11-10T09:00:00+01:00"],
    ["evt_affected001", MARC, "updatePerson", SOFIA, "2026-11-10T12:00:00+01:00"],
    ["evt_affected002", MARC, "correctBill", DELVAUX, "2026-11-10T13:00:00+01:00", { affectedPersonId: SOFIA }],
    ["evt_late2330001", MARC, "correctBill", DELVAUX, "2026-11-10T23:30:00+01:00"], // 22:30 UTC: still 10 Nov in Brussels
    ["evt_early003001", MARC, "correctBill", DELVAUX, "2026-11-11T00:30:00+01:00"], // 23:30 UTC on 10 Nov: 11 Nov in Brussels
    ["evt_ownitem0001", CAMILLE, "addDocument", camilleDoc, "2026-11-12T08:00:00+01:00"],
    ["evt_notown00001", MARC, "addDocument", camilleDoc, "2026-11-12T08:30:00+01:00"],
    ["evt_bankchange01", MARC, "bankAccountsSupplier", "sup_delvaux01", "2026-11-12T10:00:00+01:00"],
    ["evt_lumenrow001", MARC, "correctBill", lumenBill, "2026-11-12T11:00:00+01:00"],
  ];
  for (const [id, personId, action, recordId, at, detail] of rows) insertEvent(a.rig, { id, personId, action, recordId, at, ...(detail ? { detail } : {}) });
}, RIG_TIMEOUT_MS);
afterAll(async () => void (await a?.rig.close()), RIG_TIMEOUT_MS);

describe.skipIf(!DB)("SEC-24 Activity filters", () => {
  it("SEC-24 the view 'Supplier bank changes' lists only events of kind supplier.bank_account_changed", T, async () => {
    const bank = await a.page("marc", "?kind=supplier.bank_account_changed");
    expect(ids(bank.events)).toEqual(["evt_bankchange01"]);
    expect(bank.events[0]).toMatchObject({ kind: "supplier.bank_account_changed", record: { id: "sup_delvaux01", type: "supplier" } });
    expect(bank.events[0]?.text).toMatch(/Delvaux/);
  });

  it("SEC-24 actor, acted on own item both ways, and words", T, async () => {
    const byCamille = (await a.page("marc", `?actor=${CAMILLE}`)).events;
    expect(ids(byCamille).sort()).toEqual(["evt_camille0001", "evt_ownitem0001"]);
    const own = (await a.page("marc", "?ownItem=true")).events;
    expect(ids(own), "Camille acted on the document she added").toContain("evt_ownitem0001");
    expect(own.every((e) => e.ownItem)).toBe(true);
    const notOwn = (await a.page("marc", "?ownItem=false")).events;
    expect([ids(notOwn).includes("evt_notown00001"), ids(notOwn).includes("evt_ownitem0001")], "Marc acted on Camille's document").toEqual([true, false]);
    const words = (await a.page("marc", "?q=delvaux")).events;
    expect(ids(words)).toEqual(expect.arrayContaining(["evt_camille0001", "evt_bankchange01"]));
    expect(words.every((e) => /delvaux/i.test(`${e.text} ${e.record.id}`)), "every row found names Delvaux").toBe(true);
  });

  it("SEC-24 dates keep the rows of the asked day only, on rows of two different days, cut at midnight Brussels time", T, async () => {
    const tenth = (await a.page("marc", "?from=2026-11-10&to=2026-11-10")).events;
    expect(ids(tenth).sort()).toEqual(["evt_affected001", "evt_affected002", "evt_camille0001", "evt_late2330001"]);
    expect(ids((await a.page("marc", "?from=2026-11-11&to=2026-11-11")).events), "00:30 Brussels belongs to the 11th").toEqual(["evt_early003001"]);
    const twelfth = (await a.page("marc", "?from=2026-11-12")).events;
    expect(ids(twelfth)).toEqual(expect.arrayContaining(["evt_ownitem0001", "evt_bankchange01", "evt_lumenrow001"]));
    expect(ids(twelfth).filter((id) => ids(tenth).includes(id)), "no row of the 10th on or after the 12th").toEqual([]);
  });

  it("SEC-24 the entity filter keeps Lumen rows, and there is at least one", T, async () => {
    const lumen = (await a.page("marc", `?entityId=${LUMEN}`)).events;
    expect(ids(lumen), "the Lumen row").toContain("evt_lumenrow001");
    expect(lumen.filter((e) => e.entity?.id !== LUMEN).map((e) => e.id), "no row of another entity").toEqual([]);
  });

  it("SEC-24 the affected-person filter keeps the rows about Sofia: her own record, or a row naming her", T, async () => {
    const aboutSofia = (await a.page("marc", `?affectedPerson=${SOFIA}`)).events;
    expect(ids(aboutSofia).sort()).toEqual(["evt_affected001", "evt_affected002"]);
    expect(aboutSofia.every((e) => e.affectedPerson?.id === SOFIA)).toBe(true);
  });

  it("SEC-24 pages follow the cursor newest first; bad filters answer invalid", T, async () => {
    const one = await a.page("marc", "?pageSize=1");
    expect([one.events.length, typeof one.nextCursor]).toEqual([1, "string"]);
    const two = await a.page("marc", `?pageSize=1&cursor=${encodeURIComponent(one.nextCursor ?? "")}`);
    expect(two.events[0]?.id, "the next page starts after the first").not.toBe(one.events[0]?.id);
    expect([one.events[0]?.id, two.events[0]?.id], "two pages of 1 are the page of 2").toEqual(ids((await a.page("marc", "?pageSize=2")).events));
    expectNewestFirst([...one.events, ...two.events]);
    for (const bad of ["?kind=no.such_kind", "?pageSize=0", "?pageSize=101", "?from=17-11-2026", "?cursor=nonsense", "?ownItem=maybe", "?from=2026-11-12&to=2026-11-10"]) {
      expectRefused(await a.call("marc", "GET", `/v1/activity${bad}`), ["invalid"], `listActivity ${bad}`);
    }
  });
});
