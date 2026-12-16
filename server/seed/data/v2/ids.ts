/**
 * Ids of the version 2 demo seed (docs/JOURNEYS.md "Version 2", demo values of each area's section 10).
 * The version 1 group (server/seed/data/group.ts) keeps its own ids; these are the records version 2 adds.
 * Every id follows the contract's pattern `<prefix>_[0-9a-z]{6,40}`; a spec id with an underscore after the
 * prefix (for example `loc_aurore_site`) loses it here (`loc_auroresite`), the only rename.
 */
export const P = {
  lucas: "per_lucas01", // Lucas Martin, Lumen, base role employee (expenses.md 10)
  inesDubois: "per_inesdub1", // Inès Dubois, member of Lumen, Lucas's manager (expenses.md 10)
  inesLambert: "per_ines01", // Inès Lambert, Aurore, base role employee, reports to Camille (reimbursements.md 10; the specs' per_ines01)
  julien: "per_julien01", // Julien Peeters, Aurore, base role employee (travel.md 10)
  nora: "per_nora01", // Nora Willems, member of Aurore, budget owner (budgets.md 10)
  julie: "per_julie01", // Julie, member of Lumen (procurement.md 10)
  nadia: "per_nadia01", // Nadia Peeters, outside accountant, bookkeeper (accounting-sync.md 10)
} as const;

export const SUP = {
  cloudline: "sup_cloudline1", // Cloudline Software Inc., invoices in USD (multi-entity.md 10)
  hygiena: "sup_hygiena01", // Hygiena Pro SRL (procurement.md 10)
} as const;

export const MV = {
  brasserieDuParc: "mv_bdp20261112", // Lumen card 4421, €86.40, 12 Nov (EXP-1)
  carrefour: "mv_carref1113", // Aurore card, €18.40, 13 Nov (APP-1)
  tnt: "mv_tnt20261106", // Aurore, €480.00, 6 Nov: the 6130 Transport actual before BUD-2
  anthropic: "mv_anth1102", // Aurore, €312.40, 2 Nov, matched by v1 J1 (AIC-4)
  cloudline: "mv_cloud20261103", // Aurore, €222.38, 3 Nov, $240.00 original (ENT-2)
  bol: "mv_bolaur1112", // Aurore, €64.99, 12 Nov, open item waiting (EXT-1)
  verhaegen: "mv_verh20261116", // Aurore, in, €605.00, structured reference 202600380011 (INV-2)
  dufour: "mv_dufour1116", // Aurore, in, €1,210.00, no reference (INV-2)
} as const;

export const OI = { cloudline: "oi_cloud20261103", bol: "oi_bolaur1112" } as const;

export const BILL = { hygiena: "bill_hygiena01" } as const;

export const V2ID = {
  expenseLucas: "exp_lucbdp1112",
  expenseCarrefour: "exp_carref1113",
  payeeInes: "pya_ineslam1",
  tripLyon: "trp_lyon2611",
  cardLucas: "bc_lum4421",
  hotelRule: "pr_aurhotel01",
  budgetAur6130: "bdl_aur6130",
  budgetLum6130: "bdl_lum6130",
  budget2026: "bud_2026ops",
  delvauxLine: "bln_dt2026118a",
  delvauxFlow: "aflw_dt2026118",
  delvauxTask1: "atsk_dt2026118a",
  delvauxAlert: "bla_dt2026118",
  delvauxChange: "sch_dtiban01",
  delvauxOldAccount: "sba_dtold0001",
  delvauxNewAccount: "sba_dtnew0001",
  aurBillsPolicy: "apol_aurbills1",
  aurBillsPolicyVersion: "apv_aurbills1",
  lumenPolicyVersion: "pv_lumenpol1",
  aurorePolicyVersion: "pv_aurorepol1",
  forecastAurore: "cfc_aur1117",
  forecastLumen: "cfc_lum1117",
  cashAccountAurore: "cac_aur2204",
  cashAccountLumen: "cac_lum5530",
  balanceAurore: "bal_aur1117",
  balanceLumen: "bal_lum1117",
  closeAurOct: "clp_aur202610",
  closeLumOct: "clp_lum202610",
  accrualAurOct: "acr_aur202610",
  statementAurOct: "bst_aur202610",
  poLumen7: "pur_lumen0007",
  poLumen7Line: "pul_lumen0007a",
  customerVerhaegen: "cus_verhaegen1",
  customerDufour: "cus_dufour01",
  invoice38: "inv_aur20260038",
  invoice31: "inv_aur20260031",
  depOperations: "dep_operations",
  depSupport: "dep_support01",
  depReports: "dep_reports01",
  locAuroreSite: "loc_auroresite",
  ledgerField: "af_ledger01",
  vatField: "af_vatcode1",
  costCentreField: "af_costctr1",
  projectField: "af_proj01",
  fxUsd1102: "fxr_usd1102",
  fxUsd1103: "fxr_usd1103",
  fxChf1116: "fxr_chf1116",
} as const;
