import { describe, expect, it } from "vitest";
import { mergeHome, type HomeRow } from "../../../src/areas/mobile-home/domain/home-cards.js";

/**
 * SPEC SOURCE: docs/spec/mobile-app.md APP-03, APP-04, 4.2 (cards, fixed order, one row per subject, totals) and
 * section 9 (Home rows of another person). The owners' rows are the input: Home only merges, counts and orders.
 */
const CAMILLE = "per_camille01", INES = "per_ines01", MARC = "per_marc01";
const row = (r: Partial<HomeRow> & Pick<HomeRow, "kind" | "forPersonId" | "subjectId">): HomeRow => ({
  ownerArea: "x", subjectOwnerPersonId: null, subjectType: r.kind, title: r.subjectId, amount: null, dueOn: null, late: false, ...r,
});
const payBack = row({ kind: "approval", ownerArea: "approvals", forPersonId: CAMILLE, subjectOwnerPersonId: INES, subjectType: "pay_back", subjectId: "pb_brico1211", title: "Brico Namur · Inès", amount: { cents: 4680, currency: "EUR" } });
const delvaux = row({ kind: "bill", ownerArea: "bill-pay", forPersonId: CAMILLE, subjectId: "bill_delvaux121", amount: { cents: 163346, currency: "EUR" } });

describe("Home merges every area's rows into four cards", () => {
  it("SVC-MOBILE-HOME-010 APP-03: Camille's Home shows Inès's €46.80 pay-back next to the Delvaux bill; Inès's Home does not show it", () => {
    const rows = [payBack, delvaux, row({ kind: "expense", forPersonId: INES, subjectOwnerPersonId: INES, subjectId: "exp_carrefour13" })];
    const camille = mergeHome({ viewerId: CAMILLE, reportingCurrency: "EUR", rows });
    expect(camille.cards.map((c) => [c.card, c.count])).toEqual([["waiting", 1], ["to_approve", 1], ["mine_to_complete", 0], ["tasks", 0]]);
    expect(camille.cards[1]?.rows[0]?.subjectId).toBe("pb_brico1211");
    expect(camille.cards[1]?.total).toEqual({ cents: 4680, currency: "EUR" });
    const ines = mergeHome({ viewerId: INES, reportingCurrency: "EUR", rows });
    expect(ines.cards.flatMap((c) => c.rows).map((r) => r.subjectId)).toEqual(["exp_carrefour13"]);
  });

  it("SVC-MOBILE-HOME-011 APP-04 (Home half): an approval of the viewer's own expense never shows under To approve", () => {
    const own = row({ kind: "approval", forPersonId: CAMILLE, subjectOwnerPersonId: CAMILLE, subjectType: "expense", subjectId: "exp_camille01" });
    expect(mergeHome({ viewerId: CAMILLE, reportingCurrency: "EUR", rows: [own] }).cards[1]?.count).toBe(0);
  });

  it("SVC-MOBILE-HOME-012 high-risk 8: an approval waiting on Marc only never reaches Camille's Home", () => {
    const marcs = { ...payBack, forPersonId: MARC };
    expect(mergeHome({ viewerId: CAMILLE, reportingCurrency: "EUR", rows: [marcs] }).cards.every((c) => c.count === 0)).toBe(true);
  });

  it("SVC-MOBILE-HOME-013 a subject given twice shows once, under approval; Tasks and Waiting count only; failed kinds are named", () => {
    const twice = [payBack, row({ kind: "pay_back", forPersonId: CAMILLE, subjectType: "pay_back", subjectId: "pb_brico1211", amount: { cents: 4680, currency: "EUR" } }), row({ kind: "close_task", forPersonId: CAMILLE, subjectId: "ct_nov2026a", amount: { cents: 999, currency: "EUR" } })];
    const h = mergeHome({ viewerId: CAMILLE, reportingCurrency: "EUR", rows: twice, unavailableKinds: ["renewal"] });
    expect(h.cards.map((c) => [c.card, c.count, c.total])).toEqual([["waiting", 0, null], ["to_approve", 1, { cents: 4680, currency: "EUR" }], ["mine_to_complete", 0, { cents: 0, currency: "EUR" }], ["tasks", 1, null]]);
    expect(h.unavailableKinds).toEqual(["renewal"]);
  });
});
