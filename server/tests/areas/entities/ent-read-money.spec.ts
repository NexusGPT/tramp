// A total read on a document may be in another currency (multi-entity.md 5.1, 5.6; ENT-23, ENT-HR-05). The contract
// takes it on the read total only; the check compares it only through the movement's original amount, never by
// conversion. Pure: no database.
import { DocumentCheck, DocumentView, Money, ReadMoney, ReadValues, TodoItem } from "@tramp/contracts";
import { describe, expect, it } from "vitest";
import { candidateTotalEqual } from "../../../src/domain/document-check/acceptance.js";
import { totalEqual } from "../../../src/domain/document-check/details.js";
import { checkDocument } from "../../../src/domain/document-check/index.js";

const read = (total: unknown) => ({
  supplier: "Figma Inc.", invoiceNumber: "INV-1", total, vat: null, date: "2026-11-12", dueOn: null, reference: "INV-1", iban: null,
  confidence: { supplier: 0.9, total: 0.9, date: 0.9, reference: 0 },
});
const usd = (cents: number) => ({ cents, currency: "USD" as const });
const eur = (cents: number) => ({ cents, currency: "EUR" as const });
// supplier, date and reference agree, so the total alone decides the verdict
const movement = { amount: eur(22238), date: "2026-11-12", reference: "INV-1", counterparty: "Figma Inc." };

describe("a read total in another currency", () => {
  it("READ-MONEY-1 the contract parses a USD read total and refuses an unknown currency code", () => {
    expect(ReadValues.safeParse(read(usd(24000))).success, "USD read total").toBe(true);
    expect(ReadValues.safeParse(read({ cents: 12000, currency: "JPY" })).success, "JPY read total").toBe(true);
    const unknown = ReadValues.safeParse(read({ cents: 24000, currency: "XXX" }));
    expect(unknown.success, "XXX is not one of tramp's currencies").toBe(false);
    expect(ReadMoney.safeParse({ cents: 1.5, currency: "USD" }).success, "minor units are whole").toBe(false);
    expect(Money.safeParse(usd(24000)).success, "every other version 1 Money stays EUR").toBe(false);
  });

  it("READ-MONEY-5 the read VAT takes tramp's currencies too, and refuses an unknown code", () => {
    expect(ReadValues.safeParse({ ...read(usd(24000)), vat: usd(4165) }).success, "USD VAT").toBe(true);
    expect(ReadValues.safeParse({ ...read(usd(24000)), vat: { cents: 4165, currency: "XXX" } }).success, "XXX VAT").toBe(false);
  });

  it("READ-MONEY-6 a bill To do item may carry its own amount beside its euro value (CORE-SEAMS 'A foreign bill in To do')", () => {
    const item = {
      kind: "bill", entity: { id: "ent_aurore01", name: "Centre Aurore" }, supplier: { id: null, name: "Figma Inc." }, amount: eur(111111),
      billId: "bill_readmoney01", dueOn: "2026-12-10", stage: "to_approve", step: 1, stepsTotal: 2, daysToDue: 23, warnings: [],
    };
    expect(TodoItem.safeParse(item).success, "control: a euro bill as version 1 sends it").toBe(true);
    const foreign = { ...item, original: { amount: usd(120000), rateDate: "2026-11-10" } };
    expect(TodoItem.safeParse(foreign).success, JSON.stringify(TodoItem.safeParse(foreign).error?.issues ?? [])).toBe(true);
    expect(TodoItem.safeParse({ ...item, original: { amount: usd(120000), rateDate: null, rate: 1.08 } }).success, "the shape is exact").toBe(false);
  });

  it("READ-MONEY-2 the check and the view carry a USD read total; the payment side stays the movement's Money", () => {
    const check = checkDocument({ movement, supplierName: null }, ReadValues.parse(read(usd(24000))));
    expect(DocumentCheck.safeParse(check).success).toBe(true);
    expect(check.details.total).toEqual({ onDocument: usd(24000), onPayment: eur(22238), equal: false });
    const view = { id: "doc_readmoney01", source: "photo", file: { url: "https://x.test/f", expiresAt: "2026-11-17T10:00:00Z", fileName: "f.jpg", contentType: "image/jpeg" }, supplier: null, invoiceNumber: null, total: usd(24000), date: null, reference: null, addedBy: null };
    expect(DocumentView.safeParse(view).success, `the view takes it: ${JSON.stringify(DocumentView.safeParse(view).error?.issues ?? [])}`).toBe(true);
  });

  it("READ-MONEY-3 a USD document never matches a EUR payment by conversion; only the original amount, same currency, exact", () => {
    const usdRead = ReadValues.parse(read(usd(24000)));
    const noOriginal = checkDocument({ movement, supplierName: null }, usdRead);
    expect([noOriginal.verdict, noOriginal.differs], "no original amount: the total differs, never a match").toEqual(["differs", ["total"]]);
    expect(checkDocument({ movement, supplierName: null, originalAmount: usd(24000) }, usdRead).verdict, "original $240.00: match").toBe("match");
    expect(checkDocument({ movement, supplierName: null, originalAmount: usd(23999) }, usdRead).verdict, "original one cent off").toBe("differs");
    expect(checkDocument({ movement, supplierName: null, originalAmount: { cents: 24000, currency: "GBP" } }, usdRead).verdict, "original in another currency").toBe("differs");
    expect(totalEqual(eur(22238), eur(22238)), "control: same currency, same cents").toBe(true);
    expect(totalEqual(usd(22238), eur(22238)), "same digits, two currencies: not equal").toBe(false);
  });

  it("READ-MONEY-4 a proposed candidate in dollars adds up only against the original amount", () => {
    expect(candidateTotalEqual([usd(10000), usd(14000)], eur(22238)), "no original: refused").toBe(false);
    expect(candidateTotalEqual([usd(10000), usd(14000)], eur(22238), usd(24000)), "two dollar invoices make the original").toBe(true);
    expect(candidateTotalEqual([usd(10000), eur(14000)], eur(22238), usd(24000)), "a mix of currencies is never equal, even when its digits add up to the original").toBe(false);
    expect(candidateTotalEqual([eur(22238)], eur(22238), usd(24000)), "control: euro documents against the euro payment").toBe(true);
  });
});
