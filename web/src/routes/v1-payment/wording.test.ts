import { describe, expect, it } from "vitest";
import { askPath, checkPath } from "./paths";
import { fullDay, initialsOf, type Movement, needsDocument, stateLine, steps, trailOf } from "./wording";

/** The Garage Nordique payment as the seeded service answers it on 17 Nov 2026 (GET /v1/movements/mv_gn20261017). */
const gn: Movement = {
  movementId: "mv_gn20261017",
  entity: { id: "ent_aurore01", name: "Centre Aurore" },
  date: "2026-10-17",
  amount: { cents: 173140, currency: "EUR" },
  direction: "out",
  counterparty: "Garage Nordique",
  counterpartyIban: null,
  reference: "GN-0937",
  account: { label: "BNP 2204", maskedIban: "BE12 •••• 2204", bankName: "BNP Paribas Fortis" },
  state: "late",
  supplier: null,
  chase: {
    state: "late",
    daysSincePayment: 31,
    handOverOn: "2026-11-20",
    daysLeftBeforeHandOver: 3,
    handOverTo: { id: "per_marc0001", name: "Marc Dumont-Vanderstraeten", initials: "MD" },
    askedDate: "2026-10-17",
    remindersSent: 3,
  },
  expected: { supplier: "Garage Nordique", amount: { cents: 173140, currency: "EUR" }, paidOn: "2026-10-17", reference: "GN-0937", accountLabel: "BNP 2204" },
  candidates: [],
  matchedDocument: null,
  reason: null,
};

describe("v1 Payment on the web: words", () => {
  it("REP-1.7 sees: the payment of 17 Oct, 31 days late, its invoice missing", () => {
    expect(fullDay(gn.date)).toBe("17 Oct 2026");
    expect(stateLine(gn)).toEqual({ text: "Document missing · 31 days late", tone: "late" });
    expect(needsDocument(gn)).toBe(true);
  });

  it("the steps: Paid done, Document late at 31 days, Matched to come", () => {
    expect(steps(gn).map((s) => [s.over, s.name, s.mark])).toEqual([
      ["17 Oct 2026", "Paid", "done"],
      ["31 days", "Document", "late"],
      ["Then", "Matched", "next"],
    ]);
  });

  it("red only for late: a waiting or matched payment never takes the late tone", () => {
    expect(stateLine({ ...gn, state: "waiting", chase: { ...gn.chase!, state: "waiting", daysSincePayment: 1 } })).toEqual({ text: "Document missing · waiting 1 day", tone: "wait" });
    expect(stateLine({ ...gn, state: "matched", chase: null }).tone).toBe("ok");
    expect(steps({ ...gn, state: "waiting" })[1]?.mark).toBe("next");
  });

  it("no drop zone for a payment that owes no document", () => {
    expect(needsDocument({ ...gn, state: "no_document_needed" })).toBe(false);
    expect(needsDocument({ ...gn, state: "money_in", direction: "in" })).toBe(false);
  });

  it("an unreadable date is shown as it came; a missing chase reads Late", () => {
    expect(fullDay("2026-13-40")).toBe("2026-13-40");
    expect(stateLine({ ...gn, chase: null }).text).toBe("Document missing · Late");
  });

  it("initials and the path above the title", () => {
    expect(initialsOf("Garage Nordique")).toBe("GN");
    expect(initialsOf("Lumen")).toBe("LU");
    expect(initialsOf("  ")).toBe("?");
    expect(trailOf("Books|Reports|Monthly close|Spending by company", "Centre Aurore")).toEqual(["Books", "Reports", "Monthly close", "Spending by company", "Centre Aurore"]);
    expect(trailOf(null, "Centre Aurore")).toEqual(["Payments", "Centre Aurore"]);
    expect(trailOf("|||", "X")).toEqual(["Payments", "X"]);
  });

  it("the links point to the paths the lead fixed, an id is encoded", () => {
    expect(askPath("mv_gn20261017")).toBe("/payments/mv_gn20261017/ask");
    expect(checkPath("mv_gn20261017", "doc_1")).toBe("/payments/mv_gn20261017/documents/doc_1");
    expect(askPath("a/b")).toBe("/payments/a%2Fb/ask");
  });
});
