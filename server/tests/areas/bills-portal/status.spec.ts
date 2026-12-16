/**
 * BILL-75: "Shows each status: Submitted, Received, Approved, Scheduled, Paid". The rule from a bill's stage and its
 * payment order to the word a supplier reads, on every stage and order state (no database).
 */
import { describe, expect, it } from "vitest";
import { paymentStatusOf, portalStatusOf } from "../../../src/areas/bills-portal/domain/portal-status.js";

describe("portal status words", () => {
  it("BILL-75 each stage and payment order state gives one of the five words (or Rejected)", () => {
    expect(portalStatusOf({ stage: "to_check", orderState: null })).toBe("Submitted");
    expect(portalStatusOf({ stage: "to_approve", orderState: null })).toBe("Received");
    expect(portalStatusOf({ stage: "to_pay", orderState: null })).toBe("Approved");
    expect(portalStatusOf({ stage: "to_pay", orderState: "refused_by_bank" }), "a refused order is not scheduled").toBe("Approved");
    expect(portalStatusOf({ stage: "to_pay", orderState: "handed_to_bank_app" })).toBe("Scheduled");
    expect(portalStatusOf({ stage: "to_pay", orderState: "seen_on_bank" })).toBe("Paid");
    expect(portalStatusOf({ stage: "paid", orderState: null })).toBe("Paid");
    expect(portalStatusOf({ stage: "rejected", orderState: null })).toBe("Rejected");
    expect(portalStatusOf({ stage: "to_pay", orderState: "draft" }), "a draft order is not scheduled").toBe("Approved");
    expect(portalStatusOf({ stage: "to_pay", orderState: "prepared" }), "a run not yet released is not scheduled").toBe("Approved");
    expect(portalStatusOf({ stage: "to_pay", orderState: "failed" })).toBe("Approved");
    expect(portalStatusOf({ stage: "to_pay", orderState: "cancelled" })).toBe("Approved");
    expect(paymentStatusOf("handed_to_bank_app")).toBe("Scheduled");
    expect(paymentStatusOf("seen_on_bank")).toBe("Paid");
    expect(paymentStatusOf("refused_by_bank")).toBe("Refused by the bank");
    expect(paymentStatusOf("failed")).toBe("Failed");
  });
});
