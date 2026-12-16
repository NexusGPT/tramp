import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DocumentCheck, MovementsApi } from "@tramp/contracts";
import type { ReadValues } from "@tramp/contracts";
import { describe, expect, it } from "vitest";
import { checkDocument } from "../src/domain/document-check/index.js";
import type { PaymentToCheck } from "../src/domain/document-check/index.js";

/**
 * SPEC SOURCE: lane acceptance (docs/lane-dag.json, domain-document-check), PRD R-009 and the rule that
 * every detail must match, docs/CONSTANTS.md C27/C28/C34, and the contract examples
 * contracts/examples/addDocument.garage-nordique-*.json. Written from the contract, never from the output.
 */

const GARAGE_NORDIQUE: PaymentToCheck = {
  movement: {
    amount: { cents: 173140, currency: "EUR" },
    date: "2026-10-17",
    reference: "GN-0937",
    counterparty: "Garage Nordique",
  },
  supplierName: "Garage Nordique",
};

function read(over: Partial<ReadValues> = {}): ReadValues {
  return {
    supplier: "Garage Nordique",
    invoiceNumber: "GN-0937",
    total: { cents: 173140, currency: "EUR" },
    vat: null,
    date: "2026-10-15",
    dueOn: null,
    reference: "GN-0937",
    iban: null,
    confidence: { supplier: 0.99, total: 0.99, date: 0.99, reference: 0.99 },
    ...over,
  };
}

function payment(over: Partial<PaymentToCheck["movement"]>, supplierName: string | null = "Garage Nordique"): PaymentToCheck {
  return { movement: { ...GARAGE_NORDIQUE.movement, ...over }, supplierName };
}

function example(name: string): { check: unknown } {
  const path = fileURLToPath(new URL(`../../contracts/examples/${name}`, import.meta.url));
  return MovementsApi.AddDocumentResponse.parse(JSON.parse(readFileSync(path, "utf8")));
}

describe("domain-document-check: the lane acceptance (Garage Nordique, EUR 1,731.40, GN-0937, paid 17 Oct)", () => {
  it("DOC-001 all four details equal: match, 4 of 4", () => {
    const c = checkDocument(GARAGE_NORDIQUE, read());
    expect(c.verdict).toBe("match");
    expect(c.equalCount).toBe(4);
    expect(c.differs).toEqual([]);
  });

  it("DOC-002 one cent less: differs, total only", () => {
    const c = checkDocument(GARAGE_NORDIQUE, read({ total: { cents: 173139, currency: "EUR" } }));
    expect(c.verdict).toBe("differs");
    expect(c.differs).toEqual(["total"]);
    expect(c.equalCount).toBe(3);
    expect(c.details.total).toEqual({ onDocument: { cents: 173139, currency: "EUR" }, onPayment: { cents: 173140, currency: "EUR" }, equal: false });
  });

  it("DOC-003 one cent more also differs (exact, no tolerance)", () => {
    const c = checkDocument(GARAGE_NORDIQUE, read({ total: { cents: 173141, currency: "EUR" } }));
    expect(c.differs).toEqual(["total"]);
  });

  it("DOC-004 a document dated after the payment beyond the window: differs, date only", () => {
    const c = checkDocument(GARAGE_NORDIQUE, read({ date: "2026-10-23" })); // 6 days after the payment
    expect(c.verdict).toBe("differs");
    expect(c.differs).toEqual(["date"]);
    expect(c.details.date).toEqual({ onDocument: "2026-10-23", onPayment: "2026-10-17", equal: false });
  });

  it("DOC-005 the verdict lists each of the four details as equal or different, in contract shape", () => {
    for (const r of [read(), read({ total: { cents: 173139, currency: "EUR" } }), read({ date: "2026-10-23" }), null]) {
      const c = DocumentCheck.parse(checkDocument(GARAGE_NORDIQUE, r));
      expect(Object.keys(c.details)).toEqual(["supplier", "total", "date", "reference"]);
      for (const d of Object.values(c.details)) expect(typeof d.equal).toBe("boolean");
      const differentNames = (["supplier", "total", "date", "reference"] as const).filter((k) => !c.details[k].equal);
      expect(c.differs).toEqual(differentNames);
      expect(c.equalCount).toBe(4 - differentNames.length);
    }
  });

  it("DOC-006 the contract examples: 4-of-4 match and one-cent-off answer exactly as the screens were built against", () => {
    expect(checkDocument(GARAGE_NORDIQUE, read())).toEqual(example("addDocument.garage-nordique-match.json").check);
    expect(checkDocument(GARAGE_NORDIQUE, read({ total: { cents: 173139, currency: "EUR" } }))).toEqual(
      example("addDocument.garage-nordique-one-cent-off.json").check,
    );
  });
});

describe("domain-document-check: the date window (C27: payment up to 5 days before the document; C28: up to 60 days after)", () => {
  it("DOC-010 document 5 days after the payment: equal (edge included)", () => {
    expect(checkDocument(GARAGE_NORDIQUE, read({ date: "2026-10-22" })).details.date.equal).toBe(true);
  });
  it("DOC-011 document the same day as the payment: equal", () => {
    expect(checkDocument(GARAGE_NORDIQUE, read({ date: "2026-10-17" })).details.date.equal).toBe(true);
  });
  it("DOC-012 document 60 days before the payment: equal (edge included)", () => {
    expect(checkDocument(GARAGE_NORDIQUE, read({ date: "2026-08-18" })).details.date.equal).toBe(true);
  });
  it("DOC-013 document 61 days before the payment: differs", () => {
    expect(checkDocument(GARAGE_NORDIQUE, read({ date: "2026-08-17" })).differs).toEqual(["date"]);
  });
  it("DOC-014 across the October clock change and a year end, days are calendar days", () => {
    expect(checkDocument(payment({ date: "2026-10-30" }), read({ date: "2026-10-25" })).details.date.equal).toBe(true);
    expect(checkDocument(payment({ date: "2027-01-03" }), read({ date: "2027-01-08" })).details.date.equal).toBe(true);
    expect(checkDocument(payment({ date: "2027-01-03" }), read({ date: "2027-01-09" })).details.date.equal).toBe(false);
  });
});

describe("domain-document-check: supplier", () => {
  it("DOC-020 case, accents and a company suffix are presentation only", () => {
    for (const s of ["GARAGE NORDIQUE SRL", "garage nordique", "Garàge Nordique", "Garage Nordique S.A."]) {
      expect(checkDocument(GARAGE_NORDIQUE, read({ supplier: s })).details.supplier.equal).toBe(true);
    }
  });
  it("DOC-021 another name differs, even a near one", () => {
    for (const s of ["Garage Nordic", "Nordique Garage", "Garage", "Garage Nordique Bis"]) {
      expect(checkDocument(GARAGE_NORDIQUE, read({ supplier: s })).differs).toEqual(["supplier"]);
    }
  });
  it("DOC-022 with no known supplier, the bank's counterparty name is the payee", () => {
    const c = checkDocument(payment({ counterparty: "GARAGE NORDIQUE SPRL" }, null), read());
    expect(c.details.supplier).toEqual({ onDocument: "Garage Nordique", onPayment: "GARAGE NORDIQUE SPRL", equal: true });
  });
  it("DOC-023 a suffix alone or an empty name is never equal", () => {
    expect(checkDocument(payment({ counterparty: "SRL" }, "SRL"), read({ supplier: "SA" })).details.supplier.equal).toBe(false);
    expect(checkDocument(GARAGE_NORDIQUE, read({ supplier: "" })).details.supplier.equal).toBe(false);
  });
});

describe("domain-document-check: reference", () => {
  it("DOC-030 the same reference written differently is equal", () => {
    for (const r of ["gn-0937", "GN 0937", "GN0937"]) {
      expect(checkDocument(GARAGE_NORDIQUE, read({ reference: r })).details.reference.equal).toBe(true);
    }
  });
  it("DOC-031 the invoice number inside the payment's free text is equal; a longer number is not", () => {
    expect(checkDocument(payment({ reference: "Facture GN-0937, merci" }), read()).details.reference.equal).toBe(true);
    expect(checkDocument(payment({ reference: "Facture GN-0937-2" }), read()).details.reference.equal).toBe(false);
    expect(checkDocument(payment({ reference: "Facture GN-09371" }), read()).details.reference.equal).toBe(false);
  });
  it("DOC-032 Belgian structured references compare by their 12 digits", () => {
    const p = payment({ reference: "+++090/1122/33417+++" });
    expect(checkDocument(p, read({ reference: "090/1122/33417" })).details.reference.equal).toBe(true);
    expect(checkDocument(p, read({ reference: "***090112233417***" })).details.reference.equal).toBe(true);
    expect(checkDocument(p, read({ reference: "+++090/1122/33418+++" })).details.reference.equal).toBe(false);
  });
  it("DOC-033 two different structured references differ even when the invoice number is in the text", () => {
    const c = checkDocument(payment({ reference: "+++090/1122/33417+++" }), read({ reference: "+++111/2222/33333+++", invoiceNumber: "090112233417" }));
    expect(c.details.reference.equal).toBe(false);
  });
  it("DOC-037 a structured document reference, a payer who wrote the invoice number in free text: equal", () => {
    const c = checkDocument(payment({ reference: "Facture GN-0937" }), read({ reference: "+++090/1122/33417+++" }));
    expect(c.details.reference.equal).toBe(true);
  });
  it("DOC-038 a plain document reference that differs is not rescued by the invoice number", () => {
    const c = checkDocument(GARAGE_NORDIQUE, read({ reference: "GN-0938", invoiceNumber: "GN-0937" }));
    expect(c.differs).toEqual(["reference"]);
  });
  it("DOC-034 no reference read: the invoice number stands in", () => {
    const c = checkDocument(GARAGE_NORDIQUE, read({ reference: null }));
    expect(c.details.reference).toEqual({ onDocument: "GN-0937", onPayment: "GN-0937", equal: true });
  });
  it("DOC-035 a payment without a reference never equals", () => {
    const c = checkDocument(payment({ reference: null }), read());
    expect(c.differs).toEqual(["reference"]);
  });
  it("DOC-036 a reference made only of punctuation is never equal", () => {
    expect(checkDocument(payment({ reference: "---" }), read({ reference: "/", invoiceNumber: null })).details.reference.equal).toBe(false);
  });
});

describe("domain-document-check: missing values and unreadable documents", () => {
  it("DOC-040 nothing read yet: unreadable, every detail different, the payment side still shown", () => {
    const c = checkDocument(GARAGE_NORDIQUE, null);
    expect(c.verdict).toBe("unreadable");
    expect(c.equalCount).toBe(0);
    expect(c.differs).toEqual(["supplier", "total", "date", "reference"]);
    expect(c.details.total.onPayment).toEqual({ cents: 173140, currency: "EUR" });
  });
  it("DOC-041 read but none of the four details found: unreadable", () => {
    const c = checkDocument(GARAGE_NORDIQUE, read({ supplier: null, total: null, date: null, reference: null, invoiceNumber: null }));
    expect(c.verdict).toBe("unreadable");
  });
  it("DOC-042 one detail missing: differs on that detail, never match", () => {
    expect(checkDocument(GARAGE_NORDIQUE, read({ total: null })).differs).toEqual(["total"]);
    expect(checkDocument(GARAGE_NORDIQUE, read({ date: null })).verdict).toBe("differs");
  });
  it("DOC-043 several details different are all named, in order", () => {
    const c = checkDocument(GARAGE_NORDIQUE, read({ reference: "GN-0938", supplier: "Lumiere Print", total: { cents: 1, currency: "EUR" } }));
    expect(c.differs).toEqual(["supplier", "total", "reference"]);
    expect(c.equalCount).toBe(1);
  });
});

describe("domain-document-check: Cabinet Alpha (compare screen)", () => {
  it("DOC-050 swapped reference digits differ; a document dated 1 day before the payment is inside the window", () => {
    // The contract example addDocument.cabinet-alpha-compare.json marks this date different (28 Oct vs 29 Oct).
    // docs/CONSTANTS.md C34 puts the date test inside the C27/C28 window, so the date is equal here: conflict reported.
    const c = checkDocument(
      { movement: { amount: { cents: 81743, currency: "EUR" }, date: "2026-10-29", reference: "INV-2219", counterparty: "Cabinet Alpha" }, supplierName: "Cabinet Alpha" },
      read({ supplier: "Cabinet Alpha", invoiceNumber: "INV-2291", reference: "INV-2291", total: { cents: 81743, currency: "EUR" }, date: "2026-10-28" }),
    );
    expect(c.differs).toEqual(["reference"]);
  });
});
