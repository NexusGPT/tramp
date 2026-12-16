import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkWords, dayLong, initialsOf, moneyText, type CheckAnswer, type Movement } from "./check-words";
import { errorWords, isNotFound, nextLine } from "./dock-words";

/** The contract's own example answers (contracts/examples), so the words are tested on the real shapes. */
function example<T>(name: string): T {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`../../../../contracts/examples/${name}.json`, import.meta.url)), "utf8")) as T;
}
const match = example<CheckAnswer>("getDocumentCheck.garage-nordique-match");
const differs = example<CheckAnswer>("getDocumentCheck.cabinet-alpha-compare");
const movement = example<Movement>("getMovement.garage-nordique");

describe("check-words: what Check the document says", () => {
  it("CHK-W01 four equal details: 4 of 4 details fit, green, every row a match", () => {
    const w = checkWords(match, movement);
    expect(w.summary).toBe("4 of 4 details fit");
    expect(w.summaryTone).toBe("ok");
    expect(w.rows.map((r) => [r.label, r.verdict])).toEqual([
      ["Supplier", "match"],
      ["Total", "match"],
      ["Date", "match"],
      ["Reference", "match"],
    ]);
    expect(w.rows[1]).toMatchObject({ onDocument: "€1,731.40", onPayment: "€1,731.40" });
  });

  it("CHK-W02 the head: supplier, Payment of <day>, the account, how the document came", () => {
    const w = checkWords(match, movement);
    expect(w.supplier).toBe("Garage Nordique");
    expect(w.initials).toBe("GN");
    expect(w.meta).toEqual(["Payment of 17 Oct 2026", "BNP 2204", "Photo taken on the phone"]);
    expect(w.paidLabel).toBe("Paid 17 Oct 2026");
    expect(w.amount).toEqual({ cents: 173140, currency: "EUR" });
    expect(w.noun).toBe("invoice");
  });

  it("CHK-W03 one differing detail: 3 of 4, amber, the row shows both values", () => {
    const w = checkWords(differs, undefined);
    expect(w.verdict).toBe("differs");
    expect(w.summary).toBe("3 of 4 details fit");
    expect(w.summaryTone).toBe("wait");
    expect(w.rows[3]).toEqual({ key: "reference", label: "Reference", onDocument: "INV-2291", onPayment: "INV-2219", verdict: "differ" });
  });

  it("CHK-W04 a detail the reader did not find reads 'Not found', never an empty cell", () => {
    const missing: CheckAnswer = { ...match, check: { ...match.check, details: { ...match.check.details, reference: { onDocument: null, onPayment: "GN-0937", equal: false } } } };
    expect(checkWords(missing, movement).rows[3]).toMatchObject({ onDocument: "Not found", onPayment: "GN-0937", verdict: "missing" });
  });

  it("CHK-W05 an unreadable document says so, in a neutral tone", () => {
    const unreadable: CheckAnswer = { ...match, check: { ...match.check, verdict: "unreadable", equalCount: 0 } };
    const w = checkWords(unreadable, movement);
    expect(w.summary).toBe("tramp could not read this document");
    expect(w.summaryTone).toBe("neutral");
  });

  it("CHK-W06 a receipt without an invoice number is called a receipt", () => {
    const receipt: CheckAnswer = { ...match, document: { ...match.document, invoiceNumber: null } };
    expect(checkWords(receipt, movement).noun).toBe("receipt");
  });

  it("CHK-W07 the small formats: days, money, initials, the next line", () => {
    expect(dayLong("2026-11-12")).toBe("12 Nov 2026");
    expect(moneyText({ cents: 6499, currency: "EUR" })).toBe("€64.99");
    expect(moneyText({ cents: 173140, currency: "EUR" })).toBe("€1,731.40");
    expect(initialsOf("Bol.com")).toBe("BO");
    expect(nextLine(null)).toBeNull();
  });

  it("CHK-W08 a refused Match and close shows the service's own words; no body says tramp did not answer", () => {
    expect(errorWords({ error: { code: "conflict", message: "This payment is already matched." } })).toBe("This payment is already matched.");
    expect(errorWords(undefined)).toBe("tramp did not answer. Try again in a moment.");
    expect(errorWords({ error: { code: "x" } })).toBe("tramp did not answer. Try again in a moment.");
  });

  it("CHK-W09 only a not_found answer counts as 'not on this payment'", () => {
    expect(isNotFound({ error: { code: "not_found", message: "no such record" } })).toBe(true);
    expect(isNotFound({ error: { code: "forbidden", message: "no" } })).toBe(false);
    expect(isNotFound(undefined)).toBe(false);
  });
});
