/**
 * The fee form 281.50 rules (bill-pay.md BILL-80, BILL-81, BILL-82; example 1 of section 10: "Fee form 281.50, Cobalt,
 * 2026. Marc sees Studio Verhaegen with €2,400.00, kind 'fees' proposed by rule (account 6130), and 'national number
 * missing'"). Pure rules, no database: svc-bills-intake's and svc-bills-pay's fee-form routes call them.
 */
import { describe, expect, it } from "vitest";
import { feeFormBeneficiaries, feeFormFile, proposeKind, taxDetailsCheck } from "../../../src/areas/bills-portal/api.js";
import type { FeePayment } from "../../../src/areas/bills-portal/api.js";

const eur = (cents: number) => ({ cents, currency: "EUR" as const });

describe("fee form 281.50 rules", () => {
  it("BILL-80 a person beneficiary with no national number shows 'missing for 281.50'", () => {
    const person = { kind: "person" as const, taxBeneficiary: true, nationalNumber: null, enterpriseNumber: null, address: "Rue de l'Exemple 1, 1000 Bruxelles" };
    expect(taxDetailsCheck(person)).toEqual({ missing: ["national number"], label: "national number missing for 281.50" });
    expect(taxDetailsCheck({ ...person, nationalNumber: "99.99.99-999.99" }), "control: filled (an invented number with no real date)").toEqual({ missing: [], label: null });
    expect(taxDetailsCheck({ ...person, nationalNumber: "  " }).missing, "blank counts as missing").toEqual(["national number"]);
    const company = { kind: "company" as const, taxBeneficiary: true, nationalNumber: null, enterpriseNumber: null, address: null };
    expect(taxDetailsCheck(company).missing, "a company needs its enterprise number, never a national number").toEqual(["enterprise number", "address"]);
    expect(taxDetailsCheck({ ...company, taxBeneficiary: false }), "not on the form: nothing is missing").toEqual({ missing: [], label: null });
  });

  it("BILL-81 Cobalt's 2026 file lists each beneficiary once with its total", () => {
    const payments: FeePayment[] = [
      { supplierId: "sup_verhaegen1", paidOn: "2026-03-10", amount: eur(150000), kind: "fees" },
      { supplierId: "sup_verhaegen1", paidOn: "2026-09-22", amount: eur(90000), kind: "fees" },
      { supplierId: "sup_agentmaes1", paidOn: "2026-05-02", amount: eur(30000), kind: "commissions" },
      { supplierId: "sup_agentmaes1", paidOn: "2026-06-02", amount: eur(12550), kind: "costs" },
      { supplierId: "sup_verhaegen1", paidOn: "2025-12-31", amount: eur(99900), kind: "fees" },
      { supplierId: "sup_agentmaes1", paidOn: "2027-01-01", amount: eur(77700), kind: "fees" },
    ];
    const lines = feeFormBeneficiaries(payments, 2026);
    expect(lines.map((l) => l.supplierId), "each beneficiary once").toEqual(["sup_agentmaes1", "sup_verhaegen1"]);
    expect(lines[1]).toEqual({ supplierId: "sup_verhaegen1", amounts: { fees: eur(240000) }, total: eur(240000) });
    expect(lines[0]).toEqual({ supplierId: "sup_agentmaes1", amounts: { commissions: eur(30000), costs: eur(12550) }, total: eur(42550) });
    const file = feeFormFile(2026, lines, { sup_verhaegen1: { name: "Studio Verhaegen", taxId: "99.99.99-999.99" }, sup_agentmaes1: { name: "Agence Maes", taxId: "0000.000.097" } });
    const rows = file.trim().split("\n");
    expect(rows[0]).toBe("year;beneficiary;tax_id;fees;commissions;benefits;costs;total");
    expect(rows.slice(1)).toEqual(["2026;Agence Maes;0000.000.097;0.00;300.00;0.00;125.50;425.50", "2026;Studio Verhaegen;99.99.99-999.99;2400.00;0.00;0.00;0.00;2400.00"]);
    expect(() => feeFormBeneficiaries([{ supplierId: "sup_x0000001", paidOn: "2026-01-01", amount: { cents: 100, currency: "USD" }, kind: "fees" }], 2026), "a payment not in euros").toThrow(/EUR/);
    expect(() => feeFormFile(2026, lines, { sup_verhaegen1: { name: "Studio Verhaegen", taxId: null } }), "a beneficiary with no name or tax id").toThrow(/sup_agentmaes1/);
  });

  it("BILL-82 a payment coded to account 6130 shows the proposed kind and its source", () => {
    const rules = [{ account: "613", kind: "costs" as const }, { account: "6130", kind: "fees" as const }];
    expect(proposeKind({ accountCode: "6130", rules, ai: { kind: "commissions" } }), "rule first, the longest account wins").toEqual({ kind: "fees", source: "rule" });
    expect(proposeKind({ accountCode: "6132", rules, ai: null })).toEqual({ kind: "costs", source: "rule" });
    expect(proposeKind({ accountCode: "6200", rules, ai: { kind: "benefits" } }), "AI second").toEqual({ kind: "benefits", source: "ai" });
    expect(proposeKind({ accountCode: "6200", rules, ai: null }), "no rule and no AI: no proposal").toBeNull();
    expect(proposeKind({ accountCode: null, rules, ai: null })).toBeNull();
  });
});
