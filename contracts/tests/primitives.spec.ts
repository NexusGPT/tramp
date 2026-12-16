import { describe, expect, it } from "vitest";
import {
  ApiError,
  Bill,
  ERROR_STATUS,
  ErrorCodeSchema,
  ID_PREFIX,
  IsoDate,
  IsoDateTime,
  Money,
  MovementId,
  Pair,
  STORES,
  STORE_NAMES,
  formatEuro,
  percentHalfUp,
  sumMoney,
} from "../src/index.js";

describe("money: integer cents + EUR", () => {
  it("CT-014 accepts €1,731.40 as 173140 cents", () => {
    expect(Money.parse({ cents: 173140, currency: "EUR" })).toEqual({ cents: 173140, currency: "EUR" });
  });
  it("CT-015 refuses floats, strings, negatives, other currencies and extra fields: nothing is coerced", () => {
    for (const bad of [
      { cents: 1731.4, currency: "EUR" },
      { cents: "173140", currency: "EUR" },
      { cents: -1, currency: "EUR" },
      { cents: 100, currency: "USD" },
      { cents: 100, currency: "EUR", euros: 1 },
      { amount: 1731.4 },
    ]) {
      expect(Money.safeParse(bad).success).toBe(false);
    }
  });
  it("CT-016 sums stay exact: the six To do items give €7,706.13", () => {
    const six = [173140, 81743, 66751, 163346, 188101, 97532].map((cents) => ({ cents, currency: "EUR" as const }));
    expect(sumMoney(six)).toEqual({ cents: 770613, currency: "EUR" });
    expect(formatEuro(sumMoney(six))).toBe("€7,706.13");
    expect(formatEuro({ cents: 5, currency: "EUR" })).toBe("€0.05");
    expect(formatEuro({ cents: 100000000, currency: "EUR" })).toBe("€1,000,000.00");
  });
});

describe("percent, half up", () => {
  it("CT-017 60/64 → 94, 1/2 → 50, 1/3 → 33, 2/3 → 67, 0/0 → null", () => {
    expect(percentHalfUp(60, 64)).toBe(94);
    expect(percentHalfUp(1, 2)).toBe(50);
    expect(percentHalfUp(1, 3)).toBe(33);
    expect(percentHalfUp(2, 3)).toBe(67);
    expect(percentHalfUp(1, 200)).toBe(1);
    expect(percentHalfUp(0, 0)).toBeNull();
  });
  it("CT-018 refuses a part above the whole", () => {
    expect(() => percentHalfUp(65, 64)).toThrow();
  });
});

describe("dates: ISO 8601", () => {
  it("CT-019 dates are YYYY-MM-DD, instants carry an offset", () => {
    expect(IsoDate.safeParse("2026-10-17").success).toBe(true);
    expect(IsoDate.safeParse("17/10/2026").success).toBe(false);
    expect(IsoDate.safeParse("2026-02-30").success).toBe(false);
    expect(IsoDateTime.safeParse("2026-11-17T09:12:00+01:00").success).toBe(true);
    expect(IsoDateTime.safeParse("2026-11-17T09:12:00").success).toBe(false);
  });
});

describe("ids: prefixed by store", () => {
  it("CT-020 every store has a distinct prefix and a schema", () => {
    const prefixes = Object.values(ID_PREFIX);
    expect(new Set(prefixes).size).toBe(prefixes.length);
    expect(STORE_NAMES).toHaveLength(15);
    expect([...STORE_NAMES].sort()).toEqual(Object.keys(ID_PREFIX).sort());
    expect(Object.keys(STORES).sort()).toEqual([...STORE_NAMES].sort());
  });
  it("CT-021 a movement id must start with mv_", () => {
    expect(MovementId.safeParse("mv_gn20261017").success).toBe(true);
    expect(MovementId.safeParse("doc_gn20261017").success).toBe(false);
    expect(MovementId.safeParse("mv_GN").success).toBe(false);
  });
});

describe("errors: one vocabulary", () => {
  it("CT-022 five domain codes plus three transport codes, each with one status", () => {
    expect([...ErrorCodeSchema.options].sort()).toEqual(Object.keys(ERROR_STATUS).sort());
    expect(ERROR_STATUS.not_found).toBe(404);
    expect(ApiError.safeParse({ error: { code: "forbidden", message: "x" } }).success).toBe(false);
  });
});

describe("states the types make unbuildable", () => {
  const base = { id: "pair_gn20261117", movementId: "mv_gn20261017", documentId: "doc_gnphoto001", rule: "four details match", createdAt: "2026-11-17T09:20:00+01:00" };
  it("CT-023 a confirmed pair without the person who confirmed it", () => {
    expect(Pair.safeParse({ ...base, state: "confirmed", confirmedBy: null, confirmedAt: null }).success).toBe(false);
    expect(Pair.safeParse({ ...base, state: "confirmed", confirmedBy: "per_camille1", confirmedAt: "2026-11-17T09:20:00+01:00" }).success).toBe(true);
  });
  it("CT-024 a sure pair carrying a person", () => {
    expect(Pair.safeParse({ ...base, state: "sure", confirmedBy: "per_camille1", confirmedAt: "2026-11-17T09:20:00+01:00" }).success).toBe(false);
  });
  it("CT-025 a bill in an unknown stage", () => {
    const bill = {
      id: "bill_dt2026118", entityId: "ent_aurore01", supplierId: "sup_delvaux01", number: "DT-2026-118", total: { cents: 163346, currency: "EUR" },
      vat: null, issuedOn: null, dueOn: "2026-12-12", iban: "BE34 0019 9471 8821", reference: null, fileKey: "k", source: "mailbox",
      stage: "to_approve", createdBy: null, createdAt: "2026-11-12T08:00:00+01:00",
    };
    expect(Bill.safeParse(bill).success).toBe(true);
    expect(Bill.safeParse({ ...bill, stage: "approved" }).success).toBe(false);
  });
});
