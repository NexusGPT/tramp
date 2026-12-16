import { describe, expect, it } from "vitest";
import { amountCents } from "../../../src/areas/mobile-home/domain/amount-text.js";
import { ibanValid, structuredRefValid } from "../../../src/areas/mobile-home/domain/checksums.js";
import { recheckDetails, type FoundDetail, type PaymentFacts } from "../../../src/areas/mobile-home/domain/found-details.js";

/**
 * SPEC SOURCE: docs/spec/mobile-app.md section 3 APP-30 and section 9 (high-risk rows 4, 5, 6): the service
 * re-checks every detail the phone claims; only a detail that holds against the payment counts. Written from the
 * spec, never from the code's answers.
 */
const at = { x: 0.6, y: 0.8, width: 0.2, height: 0.03 };
const d = (detail: FoundDetail["detail"], value: string): FoundDetail => ({ detail, value, place: at, via: "text" });
/** The Garage Nordique payment of the demo group: €1,731.40, 17 Oct, BE71 0961 2345 6769, a structured reference. */
const GARAGE: PaymentFacts = { amountCents: 173140, supplierName: "Garage Nordique", date: "2026-10-17", reference: "+++090/9337/55493+++", iban: "BE71 0961 2345 6769" };

describe("layer 1 of invoice reading, re-checked by the service", () => {
  it("SVC-MOBILE-HOME-001 APP-30: €1,731.39 over the €1,731.40 Garage Nordique payment never counts the amount; the counter stays below the wanted count", () => {
    const r = recheckDetails([d("amount", "1.731,39"), d("supplier", "GARAGE NORDIQUE SRL"), d("date", "17/10/2026"), d("iban", "BE71 0961 2345 6769")], { ...GARAGE, reference: null });
    expect(r.kept.map((k) => k.detail)).toEqual(["supplier", "date", "iban"]);
    expect([r.foundCount, r.wantedCount]).toEqual([3, 4]);
    expect(r.dropped).toEqual([expect.objectContaining({ detail: "amount", value: "1.731,39" })]);
  });

  it("SVC-MOBILE-HOME-002 high-risk 5: an IBAN with wrong check digits gets no box", () => {
    expect(ibanValid("BE71 0961 2345 6760")).toBe(false);
    expect(ibanValid("BE71 0961 2345 6769")).toBe(true);
    const r = recheckDetails([d("iban", "BE71 0961 2345 6760")], GARAGE);
    expect(r.kept).toEqual([]);
    expect(r.dropped[0]?.why).toMatch(/check digits/);
  });

  it("SVC-MOBILE-HOME-003 high-risk 6: a forged amount claimed by the phone is dropped, the exact one is kept", () => {
    expect(recheckDetails([d("amount", "1,731.40")], GARAGE).foundCount).toBe(1);
    expect(recheckDetails([d("amount", "1731.4")], GARAGE).foundCount).toBe(0);
    expect(recheckDetails([d("amount", "1.731,41")], GARAGE).foundCount).toBe(0);
  });

  it("SVC-MOBILE-HOME-004 a Belgian structured reference counts only when its modulo 97 holds and it is the payment's", () => {
    expect(structuredRefValid("+++090/9337/55493+++")).toBe(true);
    expect(structuredRefValid("+++090/9337/55494+++")).toBe(false);
    expect(recheckDetails([d("reference", "090/9337/55493")], GARAGE).foundCount).toBe(1);
    expect(recheckDetails([d("reference", "+++090/9337/55494+++")], GARAGE).dropped[0]?.why).toMatch(/checksum/);
  });

  it("SVC-MOBILE-HOME-005 the date counts only 5 days before to 1 day after the bank's date; a card receipt wants 3 details", () => {
    expect(recheckDetails([d("date", "12/10/2026")], GARAGE).foundCount).toBe(1);
    expect(recheckDetails([d("date", "11/10/2026")], GARAGE).foundCount).toBe(0);
    expect(recheckDetails([d("date", "19/10/2026")], GARAGE).foundCount).toBe(0);
    expect(recheckDetails([], { amountCents: 1840, supplierName: "Carrefour Market", date: "2026-11-13", reference: null, iban: null }).wantedCount).toBe(3);
  });

  it("SVC-MOBILE-HOME-006 amounts are read to the cent in both writings, and nothing else is guessed", () => {
    expect([amountCents("1.731,40"), amountCents("1,731.40"), amountCents("€ 18,40"), amountCents("18.40 EUR")]).toEqual([173140, 173140, 1840, 1840]);
    expect([amountCents("1731"), amountCents("1.731.40"), amountCents("18,400")]).toEqual([null, null, null]);
  });
});
