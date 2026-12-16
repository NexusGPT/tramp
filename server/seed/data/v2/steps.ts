import type { Movement } from "@tramp/contracts";
import { doc, mv, surePair } from "../../build.js";
import { at, openItem, read } from "../../kit.js";
import { AURORE, AURORE_IBAN, LUMEN, LUMEN_IBAN, MARC, ORG } from "../group.js";
import { AURORE_BILLS_TWO_STEPS } from "./approvals.js";
import { MV, OI, P, SUP, V2ID } from "./ids.js";
import { part, type StepPart } from "./step-part.js";
import { close1, pur2, sync2 } from "./steps-books.js";

/**
 * What one journey needs and the base seed leaves out, so the base keeps every signed version 1 number (a
 * record that only one journey needs is loaded when that journey starts).
 * `seed/v2/step.ts <step id>` loads the part of the step's journey, idempotently: rows by id (an existing id is
 * kept), updates that set a fixed value. Every movement version 1's stores would count is here, not in the base.
 */
const aur = { entityId: AURORE, accountIban: AURORE_IBAN };
const base = { organisationId: ORG };
const expense = (id: string, entityId: string, movementId: string, spenderPersonId: string, bankCardId: string | null) => ({
  ...base, id, entityId, movementId, spenderPersonId, bankCardId, spendLimitId: null, budgetLineId: null, memo: null, memoSource: null,
  state: "to_complete", verdict: null, clearedByAi: false, submittedAt: null, syncedAt: null, changedAfterSync: false,
});
const requirements = (entityId: string, expenseId: string, key: string, kinds: string[]) =>
  kinds.map((kind) => ({ ...base, id: `rq_${key}${kind.slice(0, 4)}`, entityId, expenseId, kind, state: "missing", ruleId: null, dismissedBy: null }));
const incoming = (m: Movement): Movement => ({ ...m, direction: "in" });

/** EXP-1: Lucas's card payment at Brasserie du Parc, €86.40, 12 Nov, and its expense with three requirements. */
const exp1 = (): StepPart => part(
  { movements: [mv({ entityId: LUMEN, accountIban: LUMEN_IBAN, id: MV.brasserieDuParc, date: "2026-11-12", time: "13:41", cents: 8640, counterparty: "Brasserie du Parc", freeText: "CARD 4421 BRASSERIE DU PARC" })] },
  { expense: [expense(V2ID.expenseLucas, LUMEN, MV.brasserieDuParc, P.lucas, V2ID.cardLucas)], requirement: requirements(LUMEN, V2ID.expenseLucas, "lucbdp1", ["receipt", "memo", "attendees"]) },
);

/** APP-1: Inès Lambert's card payment at Carrefour Market, €18.40, 13 Nov, and its expense (receipt, memo). */
const app1 = (): StepPart => part(
  { movements: [mv({ ...aur, id: MV.carrefour, date: "2026-11-13", time: "17:05", cents: 1840, counterparty: "Carrefour Market", freeText: "CARD CARREFOUR MARKET" })] },
  { expense: [expense(V2ID.expenseCarrefour, AURORE, MV.carrefour, P.inesLambert, null)], requirement: requirements(AURORE, V2ID.expenseCarrefour, "carref1", ["receipt", "memo"]) },
);

/** BUD-2: the November actual €480.00 of Aurore / 6130 (TNT Express, 6 Nov) on its line, and the Delvaux flow on
 * version 2 of Aurore's bill policy, with Nora's budget-owner step (3 steps). */
const bud2 = (): StepPart => part(
  { movements: [mv({ ...aur, id: MV.tnt, date: "2026-11-06", time: "10:15", cents: 48000, counterparty: "TNT Express Belgium", counterpartyIban: "BE00 0000 0000 4800" })] },
  {
    approval_policy_version: [{ ...base, id: "apv_aurbills2", policyId: V2ID.aurBillsPolicy, number: 2, state: "published", writtenBy: MARC, publishedAt: at("2026-11-10", "09:00"), reviewedBy: null,
      changeNote: "Budget owner step below 80% remaining (APR-2.4)", tree: { steps: [AURORE_BILLS_TWO_STEPS.steps[0], { position: 2, approver: { budgetOwnerOf: "bill_line" }, when: { budgetRemainingBelowPercent: 80 } }, { ...AURORE_BILLS_TWO_STEPS.steps[1], position: 3 }] } }],
    budget_link: [{ ...base, id: "bdk_tnt1106", budgetId: V2ID.budget2026, subjectType: "movement", subjectId: MV.tnt, budgetLineId: V2ID.budgetAur6130, source: "match", budgetOnly: false, setBy: null }],
  },
  [{ sql: "UPDATE approval_flow SET policy_version_id = $2 WHERE id = $1", params: [V2ID.delvauxFlow, "apv_aurbills2"] }],
);

/** AIC-4: Anthropic's October charge, €312.40 on 2 Nov, matched to its invoice as in v1 J1. */
const aic4 = (): StepPart => part({
  movements: [mv({ ...aur, id: MV.anthropic, date: "2026-11-02", time: "06:10", cents: 31240, counterparty: "ANTHROPIC", freeText: "ANTHROPIC OCT 2026" })],
  documents: [doc({ id: "doc_anth1101", entityId: AURORE, source: "mailbox", fileName: "anthropic-invoice-2026-10.pdf", createdAt: at("2026-11-01", "04:00"), read: read({ supplier: "Anthropic", total: 31240, date: "2026-11-01", invoiceNumber: "ANT-2026-10-0412" }) })],
  pairs: [surePair("pair_anth1102", MV.anthropic, "doc_anth1101", "invoice total equals the payment and same supplier", "2026-11-02")],
});

/** INV-2: the two incoming payments the bank read of 17 Nov brings to Aurore (dated 16 Nov, receivables.md 10). */
const inv2 = (): StepPart => part({ movements: [
  incoming(mv({ ...aur, id: MV.verhaegen, date: "2026-11-16", time: "09:02", cents: 60500, counterparty: "ATELIER VERHAEGEN SRL", counterpartyIban: "BE00 0000 0000 6050", structuredReference: "202600380011" })),
  incoming(mv({ ...aur, id: MV.dufour, date: "2026-11-16", time: "11:30", cents: 121000, counterparty: "CABINET DUFOUR SRL", counterpartyIban: "BE00 0000 0000 1210" })),
] });

/** ENT-2: Cloudline's dollar payment, open, 14 days (multi-entity.md 10). */
const ent2 = (): StepPart => part({
  suppliers: [{ id: SUP.cloudline, organisationId: ORG, name: "Cloudline Software Inc.", email: "billing@cloudline.example", emailDomains: ["cloudline.example"], knownIbans: [] }],
  movements: [mv({ ...aur, id: MV.cloudline, date: "2026-11-03", time: "15:22", cents: 22238, counterparty: "Cloudline Software Inc.", freeText: "CL-88214 USD 240.00" })],
  openItems: [openItem(OI.cloudline, AURORE, MV.cloudline, "2026-11-03")],
});

/** EXT-1: Aurore's Bol.com payment of 12 Nov, its document awaited (extension.md 10). */
const ext1 = (): StepPart => part({
  movements: [mv({ ...aur, id: MV.bol, date: "2026-11-12", time: "20:47", cents: 6499, counterparty: "Bol.com", counterpartyIban: "BE00 0000 0000 6499" })],
  openItems: [openItem(OI.bol, AURORE, MV.bol, "2026-11-12")],
});

/** The loader of each journey that has one; `baseReady` is the base seed's count of ready codings. */
export function stepPart(journey: string, baseReady: number): StepPart | null {
  const loaders: Record<string, () => StepPart> = {
    "EXP-1": exp1, "APP-1": app1, "BUD-2": bud2, "AIC-4": aic4, "INV-2": inv2, "ENT-2": ent2, "EXT-1": ext1,
    "CLOSE-1": close1, "PUR-2": pur2, "SYNC-2": () => sync2(baseReady),
  };
  return loaders[journey]?.() ?? null;
}

/** The journeys that have a loader (the rest find their needs in the base seed). */
export const STEP_JOURNEYS = ["EXP-1", "APP-1", "BUD-2", "AIC-4", "INV-2", "ENT-2", "EXT-1", "CLOSE-1", "PUR-2", "SYNC-2"] as const;
