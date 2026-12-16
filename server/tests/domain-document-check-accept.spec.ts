import type { DocumentCheck, ReadValues } from "@tramp/contracts";
import { describe, expect, it } from "vitest";
import { canAcceptDifferences, candidateTotalEqual, checkDocument, matchRefusals } from "../src/domain/document-check/index.js";
import type { PaymentToCheck } from "../src/domain/document-check/index.js";

/**
 * SPEC SOURCE: review round 1 issue I5f2941 (docs/ISSUE-LEDGER.md, critical) and its corrected target; the rule that
 * every detail must match; PRD movie 1 step 9 "One differs: the person sees both values and
 * corrects". Pure rule cases; the same rule on the real service is api-match-refusal.spec.ts.
 */
const GARAGE_NORDIQUE: PaymentToCheck = {
  movement: { amount: { cents: 173140, currency: "EUR" }, date: "2026-10-17", reference: "GN-0937", counterparty: "Garage Nordique" },
  supplierName: "Garage Nordique",
};
function read(over: Partial<ReadValues> = {}): ReadValues {
  return {
    supplier: "Garage Nordique", invoiceNumber: "GN-0937", total: { cents: 173140, currency: "EUR" }, vat: null, date: "2026-10-15",
    dueOn: null, reference: "GN-0937", iban: null, confidence: { supplier: 0.99, total: 0.99, date: 0.99, reference: 0.99 }, ...over,
  };
}
/**
 * Review round 1, issue I5f2941 (critical): "Accept and match" stored a document that matched 1 of 4 details as
 * the payment's proof. The rule (every detail must match; PRD movie 1 step 9: "One differs: the person sees
 * both values and corrects"): a differing supplier or total is never accepted, at most ONE detail may differ, and
 * the person must name it.
 */
describe("domain-document-check: what a person may accept as a document mistake (I5f2941)", () => {
  const differing = (...differs: DocumentCheck["differs"]) => ({ differs });
  it("DOC-070 supplier, total and reference differ (1 of 4): refused even with all three accepted", () => {
    const r = matchRefusals(differing("supplier", "total", "reference"), ["supplier", "total", "reference"]);
    expect(r.map((x) => x.detail)).toEqual(["supplier", "total"]);
  });
  it("DOC-071 a total one cent off, alone and accepted: refused", () => {
    const c = checkDocument(GARAGE_NORDIQUE, read({ total: { cents: 173139, currency: "EUR" } }));
    expect(matchRefusals(c, ["total"]).map((x) => x.detail)).toEqual(["total"]);
  });
  it("DOC-072 another supplier, alone and accepted: refused", () => {
    expect(matchRefusals(differing("supplier"), ["supplier"]).map((x) => x.detail)).toEqual(["supplier"]);
  });
  it("DOC-073 date and reference both differ, both accepted: refused, both named", () => {
    expect(matchRefusals(differing("date", "reference"), ["date", "reference"]).map((x) => x.detail)).toEqual(["date", "reference"]);
  });
  it("DOC-074 one differing reference: refused until named, then accepted", () => {
    expect(matchRefusals(differing("reference"), []).map((x) => x.detail)).toEqual(["reference"]);
    expect(matchRefusals(differing("reference"), ["total"]).map((x) => x.detail)).toEqual(["reference"]);
    expect(matchRefusals(differing("reference"), ["reference"])).toEqual([]);
    expect(matchRefusals(differing("date"), ["date"])).toEqual([]);
  });
  it("DOC-075 an unreadable document differs on all four: never accepted; a match needs nothing accepted", () => {
    const c = checkDocument(GARAGE_NORDIQUE, null);
    expect(matchRefusals(c, ["supplier", "total", "date", "reference"]).length).toBeGreaterThan(0);
    expect(canAcceptDifferences(c)).toBe(false);
    expect(matchRefusals(checkDocument(GARAGE_NORDIQUE, read()), [])).toEqual([]);
    expect(canAcceptDifferences(checkDocument(GARAGE_NORDIQUE, read()))).toBe(false);
    expect(canAcceptDifferences(differing("date"))).toBe(true);
    expect(canAcceptDifferences(differing("total"))).toBe(false);
  });
});

describe("domain-document-check: confirming a candidate tramp proposed", () => {
  const eur = (cents: number) => ({ cents, currency: "EUR" as const });
  it("DOC-076 one document: equal to the cent confirms; one cent off either way, or no total read, is refused", () => {
    expect(candidateTotalEqual([eur(66751)], eur(66751))).toBe(true);
    expect(candidateTotalEqual([eur(66750)], eur(66751))).toBe(false);
    expect(candidateTotalEqual([eur(66752)], eur(66751))).toBe(false);
    expect(candidateTotalEqual([null], eur(66751))).toBe(false);
    expect(candidateTotalEqual([], eur(66751))).toBe(false);
  });
  it("DOC-077 a group of documents: their totals must add up to the payment to the cent", () => {
    expect(candidateTotalEqual([eur(40000), eur(26751)], eur(66751))).toBe(true);
    expect(candidateTotalEqual([eur(40000), eur(26750)], eur(66751))).toBe(false);
    expect(candidateTotalEqual([eur(40000), null], eur(66751))).toBe(false);
  });
});
