// The P1 rows of docs/spec/multi-entity.md section 3 whose rule lives in this part's domain while the screen or
// the record that shows it belongs to another part (see docs/lanes/svc-entities.md "Core seams").
import { V2 } from "@tramp/contracts";
import { describe, expect, it } from "vitest";
import { requireAllowedCurrency } from "../../../src/areas/entities/domain/currency-rule.js";
import { crossEntityDuplicates } from "../../../src/areas/entities/domain/cross-entity-duplicates.js";
import { foreignPairLevel } from "../../../src/areas/entities/domain/foreign-pair.js";
import { CONVERTED_NOTE, groupTotal } from "../../../src/areas/entities/domain/group-total.js";
import { originalAmountOf } from "../../../src/areas/entities/domain/original-amount.js";

type Row = V2.FxRateRow;
const rate = (id: string, currency: "CHF" | "USD", rateDate: string, micros: number): Row => ({ id, currency, rateDate, perEuro: { micros, currency, per: "euro" } });
const CHF_13 = rate("fxr_chf20261113", "CHF", "2026-11-13", 931_200);
const USD_10 = rate("fxr_usd20261110", "USD", "2026-11-10", 1_079_200);
const eur = (cents: number) => ({ cents, currency: "EUR" as const });
const usd = (cents: number) => ({ cents, currency: "USD" as const });

describe("multi-entity P1 rows, domain", () => {
  it("ENT-17 a CHF pay-back in an EUR-only entity is invalid: currency not allowed for Aurore", () => {
    const aurore = { name: "Aurore", allowedCurrencies: ["EUR"] };
    let refused: unknown = null;
    try {
      requireAllowedCurrency(aurore, "CHF");
    } catch (e) {
      refused = e;
    }
    expect(refused, "the CHF amount is refused").toMatchObject({ code: "invalid" });
    expect(String((refused as Error).message)).toContain("currency not allowed for Aurore");
    expect(() => requireAllowedCurrency(aurore, "EUR"), "control: EUR passes").not.toThrow();
  });

  it("ENT-20 a Group total with CHF items says it was converted; with none, no such line", () => {
    const mixed = groupTotal([{ money: eur(5000), date: "2026-11-16" }, { money: { cents: 10000, currency: "CHF" }, date: "2026-11-15" }], "EUR", [CHF_13]);
    expect(mixed.note, "the converted total says so").toBe("converted at ECB rates of each item's date");
    expect(CONVERTED_NOTE).toBe(mixed.note);
    expect(mixed.total, "CHF 100.00 at the 13 Nov rate is €107.39").toEqual(eur(15739));
    const euroOnly = groupTotal([{ money: eur(5000), date: "2026-11-16" }, { money: eur(250), date: "2026-11-02" }], "EUR", [CHF_13]);
    expect(euroOnly.note, "no conversion, no line").toBeNull();
    expect(euroOnly.total).toEqual(eur(5250));
  });

  it("ENT-21 a €222.38 movement with original $240.00 shows $240.00 and the marker; with no original, none", () => {
    const shown = originalAmountOf({ amount: eur(22238), originalAmount: usd(24000) }, "en-US");
    expect(shown).toEqual({ text: "$240.00", marker: true });
    expect(originalAmountOf({ amount: eur(22238), originalAmount: null }, "en-US"), "no original, no marker").toBeNull();
  });

  it("ENT-23 a $240.00 invoice sure-pairs a movement whose original is $240.00; with no original it is only uncertain", () => {
    const base = { document: usd(24000), movement: eur(22238), date: "2026-11-10", rates: [USD_10] };
    expect(foreignPairLevel({ ...base, originalAmount: usd(24000) })).toBe("sure");
    expect(foreignPairLevel({ ...base, originalAmount: null }), "converted within 2%: uncertain, never sure").toBe("uncertain");
    expect(foreignPairLevel({ ...base, document: usd(30000), originalAmount: usd(24000) }), "control: another amount").toBe("none");
    expect(foreignPairLevel({ ...base, document: usd(30000), originalAmount: null }), "control: far from the converted amount").toBe("none");
  });

  it("ENT-30 Imprimerie Wallonne €418.00 F-2026-311 paid by Lumen and Cobalt is one row naming both entities", () => {
    const mv = (id: string, entityId: string, entityName: string, date: string, cents = 41800, reference = "F-2026-311") => ({
      id, entityId, entityName, date, direction: "out" as const, amount: eur(cents), counterparty: "Imprimerie Wallonne", counterpartyIban: "BE71 0961 2345 6769", reference,
    });
    const rows = crossEntityDuplicates([
      mv("mv_lum0000001", "ent_lumen001", "Centre Lumen", "2026-11-05"),
      mv("mv_cob0000001", "ent_cobalt01", "Centre Cobalt", "2026-11-09"),
      mv("mv_cob0000002", "ent_cobalt01", "Centre Cobalt", "2026-11-09", 41900, "F-2026-312"),
      mv("mv_lum0000002", "ent_lumen001", "Centre Lumen", "2026-11-12", 41800, "F-2026-311"),
    ]);
    expect(rows.length, "Lumen 5 Nov with Cobalt 9 Nov, and Cobalt 9 Nov with Lumen 12 Nov: one row per pair across two entities").toBe(2);
    const first = rows.find((r) => r.movementIds.includes("mv_lum0000001"));
    expect(first?.entityNames.slice().sort()).toEqual(["Centre Cobalt", "Centre Lumen"]);
    expect(first?.sharedFields).toEqual(expect.arrayContaining(["supplier", "amount", "reference"]));
    expect(rows.every((r) => r.entityIds[0] !== r.entityIds[1]), "only pairs across two entities").toBe(true);
    expect(rows.some((r) => r.movementIds.includes("mv_cob0000002")), "control: another amount and reference is no duplicate").toBe(false);
    const fees = crossEntityDuplicates([
      { ...mv("mv_aur0000001", "ent_aurore01", "Centre Aurore", "2026-11-09", 743, "Frais de tenue de compte"), counterparty: "Banque", counterpartyIban: null },
      { ...mv("mv_cob0000003", "ent_cobalt01", "Centre Cobalt", "2026-11-09", 743, "Frais de tenue de compte"), counterparty: "Banque", counterpartyIban: null },
    ]);
    expect(fees, "control: each centre's own bank fee, same amount and words but no invoice number, is no duplicate").toEqual([]);
  });
});
