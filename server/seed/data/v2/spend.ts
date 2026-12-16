import { at } from "../../kit.js";
import { money, rate, type V2Records } from "../../v2/kit.js";
import { AURORE, COBALT, LUMEN, LUMEN_IBAN, MARC, ORG } from "../group.js";
import { P, V2ID } from "./ids.js";

/**
 * Spending records of version 2 in the base seed (invented): Lumen's and Aurore's written policies (version 1 of
 * each, published, and their rules), the memo
 * suggestion and attendee book of EXP-1, Inès Lambert's payee account (PAY-1), the pay-back settings of every
 * entity (one row per entity, DM-Q7), the Lyon trip of TRV-2, Lucas's card and each organisation's "Purchases" program. The expenses of EXP-1 and APP-1 come with their
 * card movements at those journeys' start (steps.ts).
 */
const base = { organisationId: ORG };
const rule = (id: string, entityId: string, policyVersionId: string, appliesTo: string, kind: string, sentence: string, conditions: object, effect: object, outcome: string | null) => ({
  ...base, id, entityId, policyVersionId, appliesTo, kind, sentence, conditions, audience: null, effect, outcome, notifyPersonId: null, fromTemplate: false, changed: false, writtenByArea: appliesTo === "trip" ? "travel" : "expenses",
});
const SETTINGS_AT = at("2026-11-02", "09:00");
/** The three demo organisations: each holds one published spend program "Purchases" (lead's ruling, CORE-SEAMS-V2 wave 2b). */
const SEED_ORGS = [[ORG, "demo"], ["org_team00001", "team"], ["org_solo00001", "solo"]] as const;
const payBackSetting = (id: string, organisationId: string, entityId: string, on: boolean) => ({
  id, organisationId, entityId, payBacksEnabled: on, purchaseEnabled: on, kilometresEnabled: on, dailyAllowanceEnabled: on,
  kilometreRate: on ? rate(400000, "EUR", "km") : null, declarationMax: on ? money(7500) : null, manualKmMax: 200,
  approverRule: "manager", paymentDay: null, messagePattern: on ? "Pay-back {initial} {surname} {id}" : null, updatedAt: SETTINGS_AT,
});

export function v2Spend(): V2Records {
  const lum = V2ID.lumenPolicyVersion;
  const aur = V2ID.aurorePolicyVersion;
  return {
    policy_version: [
      { ...base, id: lum, entityId: LUMEN, number: 1, state: "published", publishedBy: MARC, publishedAt: SETTINGS_AT },
      { ...base, id: aur, entityId: AURORE, number: 1, state: "published", publishedBy: MARC, publishedAt: SETTINGS_AT },
    ],
    policy_rule: [
      rule("pr_lumrcpt25", LUMEN, lum, "expense", "requirement", "Receipt needed from €25", { amountFrom: money(2500) }, { require: "receipt" }, null),
      rule("pr_lummemomeal", LUMEN, lum, "expense", "requirement", "Memo needed for meals", { category: "meals" }, { require: "memo" }, null),
      rule("pr_lumatt50", LUMEN, lum, "expense", "requirement", "Attendees needed for meals above €50", { category: "meals", amountAbove: money(5000) }, { require: "attendees" }, null),
      rule("pr_lumhotel180", LUMEN, lum, "expense", "limit", "Hotel: at most €180 a night", { category: "hotel" }, { maxPerNight: money(18000) }, "out_of_policy"),
      rule("pr_lumdecl75", LUMEN, lum, "expense", "limit", "Declarations up to €75", { declaration: true }, { maxAmount: money(7500) }, "needs_review"),
      rule(V2ID.hotelRule, AURORE, aur, "trip", "limit", "Hotel: at most €180.00 a night", { category: "hotel" }, { maxPerNight: money(18000) }, "out_of_policy"),
      rule("pr_aurcabin01", AURORE, aur, "trip", "limit", "Flights under 6 hours: economy", { flightHoursBelow: 6 }, { cabin: "economy" }, "needs_review"),
    ],
    bank_card: [{ ...base, id: V2ID.cardLucas, entityId: LUMEN, bankAccountIban: LUMEN_IBAN, last4: "4421", holderPersonId: P.lucas, programId: null, firstSeenOn: "2026-09-02", lastSeenOn: "2026-11-12" }],
    spend_program: SEED_ORGS.map(([organisationId, key]) => ({
      id: `prg_${key}purch1`, organisationId, name: "Purchases", description: null, groupId: null, kind: "standard", approvalOnly: "no", amountMode: "custom", amount: null,
      interval: null, rollover: null, issuance: "requestable", eligibility: { everyone: true }, defaultCoding: null, autoReady: false, reviewerIds: [], approvalPolicyId: null, state: "published",
    })),
    memo_rule: [{ ...base, id: "mr_lucclient1", entityId: LUMEN, personId: P.lucas, scope: "supplier", counterpartyKey: "brasserie du parc", bankCardId: null, text: "Client lunch" }],
    attendee: [{ ...base, id: "att_jeandupont1", entityId: LUMEN, name: "Jean Dupont", kind: "client", company: "Dupont Conseil", email: null, personId: null, healthcareProfessional: false }],
    payee_account: [{ ...base, id: V2ID.payeeInes, entityId: AURORE, personId: P.inesLambert, holderName: "Inès Lambert", iban: "BE71 0961 2345 6769", country: "BE", currency: "EUR", check: "typed", changedAt: null }],
    pay_back_setting: [
      payBackSetting("pbst_aurore01", ORG, AURORE, true),
      payBackSetting("pbst_lumen001", ORG, LUMEN, false),
      payBackSetting("pbst_cobalt01", ORG, COBALT, false),
      payBackSetting("pbst_team00001", "org_team00001", "ent_team00001", false),
      payBackSetting("pbst_solo00001", "org_solo00001", "ent_solo00001", false),
    ],
    trip: [{
      ...base, id: V2ID.tripLyon, entityId: AURORE, travellerPersonId: P.julien, guestName: null, guestEmail: null, name: "Lyon training", purpose: "Training",
      startDate: "2026-11-24", endDate: "2026-11-26", destinations: [{ city: "Lyon", country: "FR" }], state: "upcoming", source: "request",
      purchaseRequestId: null, refundable: "yes", createdBy: P.julien, actsForId: null,
    }],
  };
}
