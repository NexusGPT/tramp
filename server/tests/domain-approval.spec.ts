import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Access, BillStage, PersonRef } from "@tramp/contracts";
import {
  approvalState,
  approvalsToReset,
  billWarnings,
  chainOf,
  decideApprove,
  decideReject,
  resettingFields,
  stageAfterReset,
  stepsRequired,
  type ChainApproval,
  type ChainInput,
  type ChainPerson,
  type WarnedBill,
} from "../src/domain/approval/index.js";

/**
 * domain-approval (docs/lanes/domain-approval.brief.md "Done when"; the approval rules, docs/PRD.md
 * "## Organisation model"). Pure functions on the demo record of docs/JOURNEYS.md.
 */
const GROUP = "org_demogroup";
const OTHER = "org_otherco01";
const AURORE = "ent_aurore01";
const eur = (cents: number) => ({ cents, currency: "EUR" as const });
const THRESHOLD = eur(50_000);

const person = (id: string, access: Access, status: ChainPerson["status"] = "active", jobTitle: string | null = null, organisationId = GROUP): ChainPerson => ({
  id, organisationId, status, access, jobTitle,
});
const member = (id: string, entityIds = [AURORE], status: ChainPerson["status"] = "active") =>
  person(id, { role: "member", scope: { kind: "entities", entityIds } }, status, "Centre manager");
const lead = (id: string, status: ChainPerson["status"] = "active") => person(id, { role: "finance_lead", scope: { kind: "organisation" } }, status, "Parent finance");
const accountant = person("per_account1", { role: "accountant", scope: { kind: "organisation" } }, "active", "Reads only · month export");

const camille = member("per_camille1");
const paul = member("per_paul0001");
const sofia = member("per_sofia001", ["ent_lumen001"]);
const marc = lead("per_marc0001");
const nadia = lead("per_nadia001");
const TEAM = [camille, marc, sofia, accountant];

const refOf = (id: string): PersonRef => ({ id, name: id.slice(4), initials: id.slice(4, 6).toUpperCase() });
const approval = (personId: string, step: 1 | 2, verdict: "approved" | "rejected" = "approved", reset = false): ChainApproval => ({
  personId, step, verdict, at: `2026-11-17T09:${step === 1 ? "40" : "50"}:00+01:00`, reset,
});
const input = (o: { cents?: number; stage?: BillStage; createdBy?: string | null; people?: ChainPerson[]; approvals?: ChainApproval[] } = {}): ChainInput => ({
  bill: { id: "bill_test0001", entityId: AURORE, total: eur(o.cents ?? 163_346), stage: o.stage ?? "to_approve", createdBy: o.createdBy ?? null },
  entity: { id: AURORE, organisationId: GROUP, approvalThreshold: THRESHOLD },
  people: o.people ?? TEAM,
  approvals: o.approvals ?? [],
  refOf,
});
const approve = (i: ChainInput, who: string) => decideApprove(i, who, [], []);

describe("steps by amount", () => {
  it("APR-001 threshold €500: €499.99 needs 1 step, €500.00 needs 2", () => {
    expect(stepsRequired(eur(49_999), THRESHOLD, false)).toBe(1);
    expect(stepsRequired(eur(50_000), THRESHOLD, false)).toBe(2);
    expect(approvalState(input({ cents: 49_999 }), camille.id).stepsTotal).toBe(1);
    expect(approvalState(input({ cents: 50_000 }), camille.id).stepsTotal).toBe(2);
    expect(approvalState(input({ cents: 49_999 }), camille.id).mode).toBe("one_step");
    expect(approvalState(input({ cents: 50_000 }), camille.id).mode).toBe("two_steps");
  });

  it("APR-002 lone mode: 1 step even at or above the threshold", () => {
    expect(stepsRequired(eur(50_000), THRESHOLD, true)).toBe(1);
    expect(approvalState(input({ cents: 900_000, people: [marc] }), marc.id).stepsTotal).toBe(1);
  });
});

describe("the creator never approves (in a team)", () => {
  it("APR-003 a member who added a one-step bill is refused: you_added_it, not_allowed", () => {
    const i = input({ cents: 12_000, createdBy: camille.id });
    expect(approvalState(i, camille.id)).toMatchObject({ youMayApprove: false, whyNotYou: "you_added_it" });
    expect(approve(i, camille.id)).toMatchObject({ ok: false, error: { code: "not_allowed", why: "you_added_it" } });
    expect(approve(i, marc.id)).toMatchObject({ ok: true, value: { step: 1, nextStage: "to_pay", outcome: "approved" } });
  });

  it("APR-004 for every team, amount and creator, the creator is never in line for any step", () => {
    const teams = [[camille, marc], [camille, paul, marc], [camille, marc, nadia], [camille, paul, marc, nadia, accountant]];
    for (const people of teams) for (const cents of [100, 49_999, 50_000, 900_000]) for (const c of people) {
      for (const approvals of [[], [approval(people.find((p) => p.id !== c.id)?.id ?? "", 1)]]) {
        const chain = chainOf(input({ cents, createdBy: c.id, people, approvals }));
        expect(chain.lone).toBe(false);
        expect(chain.mayGive[1].has(c.id) || chain.mayGive[2].has(c.id)).toBe(false);
        expect(approve(input({ cents, createdBy: c.id, people, approvals }), c.id).ok).toBe(false);
      }
    }
  });

  it("APR-005 a finance lead who added a €500+ bill cannot give step 2 even with step 1 given", () => {
    const i = input({ createdBy: marc.id, people: [camille, marc, nadia], approvals: [approval(camille.id, 1)] });
    expect(approve(i, marc.id)).toMatchObject({ ok: false, error: { code: "not_allowed", why: "you_added_it" } });
    expect(approve(i, nadia.id)).toMatchObject({ ok: true, value: { step: 2, nextStage: "to_pay" } });
  });
});

describe("a change of bank account, supplier or total resets every approval", () => {
  const bill = { supplierId: "sup_delvaux1", total: eur(163_346), iban: "BE34 0019 9471 8821" };

  it("APR-006 supplier, total and iban each reset; number, due date, reference and the same values do not", () => {
    expect(resettingFields(bill, { supplierId: "sup_other001" })).toEqual(["supplierId"]);
    expect(resettingFields(bill, { total: eur(163_347) })).toEqual(["total"]);
    expect(resettingFields(bill, { iban: "BE71 0961 2345 6760" })).toEqual(["iban"]);
    expect(resettingFields(bill, {})).toEqual([]);
    expect(resettingFields(bill, { supplierId: "sup_delvaux1", total: eur(163_346), iban: "be34001994718821" })).toEqual([]);
  });

  it("APR-007 every live approval row is voided, rejections included; reset rows stay reset", () => {
    const rows = [{ id: "apr_a00001", reset: false }, { id: "apr_b00001", reset: true }, { id: "apr_c00001", reset: false }];
    expect(approvalsToReset(rows)).toEqual(["apr_a00001", "apr_c00001"]);
  });

  it("APR-008 after a reset the chain starts again at step 1 and the old approvals count for nothing", () => {
    const voided = [{ ...approval(camille.id, 1), reset: true }, { ...approval(marc.id, 2), reset: true }];
    const state = approvalState(input({ approvals: voided }), camille.id);
    expect(state).toMatchObject({ currentStep: 1, youMayApprove: true });
    expect(state.steps.map((s) => s.verdict)).toEqual([null, null]);
    expect(approve(input({ approvals: voided }), marc.id)).toMatchObject({ ok: false, error: { why: "not_your_step" } });
  });

  it("APR-009 stage after reset: to_pay goes back to to_approve; paid and rejected refuse the change", () => {
    expect(stageAfterReset("to_pay")).toEqual({ ok: true, value: "to_approve" });
    expect(stageAfterReset("to_approve")).toEqual({ ok: true, value: "to_approve" });
    expect(stageAfterReset("to_check")).toEqual({ ok: true, value: "to_check" });
    expect(stageAfterReset("paid")).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(stageAfterReset("rejected")).toMatchObject({ ok: false, error: { code: "conflict" } });
  });
});

describe("warnings", () => {
  const delvaux: WarnedBill = { id: "bill_dt2026118", supplierId: "sup_delvaux1", number: "DT-2026-118", total: eur(163_346), iban: "BE34 0019 9471 8821", createdAt: "2026-11-16T08:00:00+01:00" };

  it("APR-010 a bank account not among the supplier's known accounts raises new_bank_account", () => {
    expect(billWarnings(delvaux, { knownIbans: ["BE71 0961 2345 6760"] }, [])).toEqual(["new_bank_account"]);
    expect(billWarnings(delvaux, { knownIbans: [] }, [])).toEqual(["new_bank_account"]);
    expect(billWarnings(delvaux, { knownIbans: ["be34001994718821"] }, [])).toEqual([]);
  });

  it("APR-011 a repeat of supplier + number + total raises repeated_bill on the later copy only", () => {
    const known = { knownIbans: [delvaux.iban] };
    const earlier = { ...delvaux, id: "bill_dt2026001", createdAt: "2026-11-02T08:00:00+01:00", number: " dt-2026-118 " };
    expect(billWarnings(delvaux, known, [earlier])).toEqual(["repeated_bill"]);
    expect(billWarnings(earlier, known, [delvaux])).toEqual([]);
    expect(billWarnings(delvaux, known, [{ ...earlier, total: eur(163_345) }])).toEqual([]);
    expect(billWarnings(delvaux, known, [{ ...earlier, supplierId: "sup_other001" }])).toEqual([]);
    expect(billWarnings(delvaux, known, [{ ...earlier, number: "DT-2026-119" }])).toEqual([]);
    expect(billWarnings(delvaux, known, [delvaux])).toEqual([]);
    const twin = { ...delvaux, id: "bill_dt2026000" };
    expect(billWarnings(delvaux, known, [twin])).toEqual(["repeated_bill"]);
    expect(billWarnings(twin, known, [delvaux])).toEqual([]);
  });

  it("APR-012 an approval with other warnings than the bill's is refused: conflict, warnings_changed", () => {
    const i = input({ cents: 12_000 });
    expect(decideApprove(i, camille.id, ["new_bank_account"], [])).toMatchObject({ ok: false, error: { code: "conflict", why: "warnings_changed" } });
    expect(decideApprove(i, camille.id, ["new_bank_account"], ["new_bank_account"])).toMatchObject({ ok: true, value: { warningsShown: ["new_bank_account"] } });
  });
});

describe("lone-person mode", () => {
  it("APR-013 exactly one active person: the second step and the creator rule switch off, the verdict says 'approved alone'", () => {
    const i = input({ cents: 900_000, createdBy: marc.id, people: [marc] });
    const state = approvalState(i, marc.id);
    expect(state).toMatchObject({ mode: "alone", stepsTotal: 1, currentStep: 1, youMayApprove: true, whyNotYou: null });
    expect(state.steps[0]?.rule).toBe("You approve alone");
    expect(decideApprove(i, marc.id, [], [])).toEqual({ ok: true, value: { step: 1, verdict: "approved", warningsShown: [], nextStage: "to_pay", outcome: "approved alone" } });
  });

  it("APR-014 the accountant, an invited person, a removed person and another organisation's person do not count", () => {
    const stranger = person("per_strange1", { role: "finance_lead", scope: { kind: "organisation" } }, "active", null, OTHER);
    for (const extra of [accountant, member("per_invite01", [AURORE], "invited"), member("per_gone0001", [AURORE], "removed"), stranger]) {
      const i = input({ cents: 900_000, createdBy: marc.id, people: [marc, extra] });
      expect(approvalState(i, marc.id).mode).toBe("alone");
      expect(approve(i, marc.id)).toMatchObject({ ok: true, value: { outcome: "approved alone" } });
    }
    expect(approvalState(input({ cents: 900_000, createdBy: marc.id, people: [marc, camille] }), marc.id).mode).not.toBe("alone");
  });

  it("APR-015 a second approver joins: an approved bill stays approved, an open bill needs the full chain", () => {
    const approvedAlone = input({ stage: "to_pay", createdBy: marc.id, people: [marc, camille], approvals: [approval(marc.id, 1)] });
    const s = approvalState(approvedAlone, marc.id);
    expect(s).toMatchObject({ mode: "alone", stepsTotal: 1, currentStep: null, youMayApprove: false, whyNotYou: "not_in_stage" });
    expect(s.steps[0]).toMatchObject({ verdict: "approved", by: refOf(marc.id) });
    const open = input({ createdBy: marc.id, people: [marc, camille] });
    expect(approvalState(open, marc.id)).toMatchObject({ mode: "blocked_needs_second_finance_lead", stepsTotal: 2, whyNotYou: "you_added_it" });
    expect(approve(open, marc.id)).toMatchObject({ ok: false, error: { code: "not_allowed" } });
  });
});

describe("two or more people: step 2 is a finance lead who is not the creator", () => {
  it("APR-016 step 1 by the centre manager, step 2 refused to members, given by the finance lead", () => {
    const step1 = approve(input({ people: [camille, paul, marc, accountant] }), camille.id);
    expect(step1).toMatchObject({ ok: true, value: { step: 1, nextStage: "to_approve", outcome: "step 1 approved" } });
    const i = input({ people: [camille, paul, marc, accountant], approvals: [approval(camille.id, 1)] });
    expect(approve(i, paul.id)).toMatchObject({ ok: false, error: { code: "not_allowed", why: "needs_finance_lead" } });
    expect(approve(i, camille.id)).toMatchObject({ ok: false, error: { code: "conflict", why: "already_approved" } });
    expect(approve(i, accountant.id)).toMatchObject({ ok: false, error: { code: "not_allowed", why: "read_only_role" } });
    expect(approve(i, marc.id)).toMatchObject({ ok: true, value: { step: 2, nextStage: "to_pay", outcome: "approved" } });
  });

  it("APR-017 the same person never gives both steps", () => {
    const i = input({ people: [camille, marc, nadia], approvals: [approval(marc.id, 1)] });
    expect(approve(i, marc.id)).toMatchObject({ ok: false, error: { code: "conflict", why: "already_approved" } });
    expect(approve(i, nadia.id)).toMatchObject({ ok: true, value: { step: 2 } });
  });

  it("APR-018 the only finance lead added it: the bill waits, nobody approves; a second finance lead unblocks it", () => {
    const blocked = input({ createdBy: marc.id, people: [camille, paul, marc] });
    expect(approvalState(blocked, camille.id)).toMatchObject({ mode: "blocked_needs_second_finance_lead", youMayApprove: false, whyNotYou: "needs_finance_lead" });
    for (const who of [camille.id, paul.id, marc.id]) expect(approve(blocked, who).ok).toBe(false);
    const unblocked = input({ createdBy: marc.id, people: [camille, paul, marc, nadia] });
    const s = approvalState(unblocked, camille.id);
    expect(s).toMatchObject({ mode: "two_steps", youMayApprove: true });
    expect(s.steps[1]?.expected).toEqual(refOf(nadia.id));
  });

  it("APR-019 a member outside the bill's entity may not approve it", () => {
    expect(approve(input({ cents: 12_000 }), sofia.id)).toMatchObject({ ok: false, error: { code: "not_allowed", why: "not_your_step" } });
  });

  it("APR-020 reject: the current step's approver refuses it; then nothing is approvable", () => {
    expect(decideReject(input(), camille.id, "Not our order")).toEqual({ ok: true, value: { step: 1, verdict: "rejected", reason: "Not our order", nextStage: "rejected" } });
    expect(decideReject(input({ createdBy: camille.id, cents: 12_000 }), camille.id, "x")).toMatchObject({ ok: false, error: { why: "you_added_it" } });
    const after = input({ stage: "rejected", approvals: [approval(camille.id, 1, "rejected")] });
    expect(approvalState(after, marc.id)).toMatchObject({ currentStep: null, youMayApprove: false, whyNotYou: "not_in_stage" });
  });

  it("APR-021 a bill still to check or already paid takes no approval: conflict", () => {
    for (const stage of ["to_check", "to_pay", "paid"] as const) {
      expect(approve(input({ stage }), camille.id)).toMatchObject({ ok: false, error: { code: "conflict", why: "not_in_stage" } });
    }
  });
});

describe("the contract's example bills", () => {
  const example = (name: string): { approval: unknown } => JSON.parse(readFileSync(new URL(`../../contracts/examples/${name}.json`, import.meta.url), "utf8"));
  const refs: Record<string, PersonRef> = {
    per_camille1: { id: "per_camille1", name: "Camille Lefèvre", initials: "CL" },
    per_marc0001: { id: "per_marc0001", name: "Marc Dumont-Vanderstraeten", initials: "MD" },
    per_solo0001: { id: "per_solo0001", name: "Inès Martin", initials: "IM" },
    per_teamlead1: { id: "per_teamlead1", name: "Lotte Verhaegen", initials: "LV" },
  };
  const demo = (o: Parameters<typeof input>[0], entity: string, organisationId: string): ChainInput => ({
    ...input(o),
    bill: { ...input(o).bill, entityId: entity },
    entity: { id: entity, organisationId, approvalThreshold: THRESHOLD },
    refOf: (id) => refs[id] ?? refOf(id),
  });
  const group = [camille, marc, sofia, member("per_yann0001", ["ent_cobalt01"]), accountant];

  it("APR-022 Delvaux, step 1 for Camille and step 2 for Marc, equal the examples", () => {
    expect(approvalState(demo({ people: group }, AURORE, GROUP), camille.id)).toEqual(example("getBill.delvaux-camille-step1").approval);
    expect(approvalState(demo({ people: group, approvals: [approval(camille.id, 1)] }, AURORE, GROUP), marc.id)).toEqual(example("getBill.delvaux-marc-step2").approval);
  });

  it("APR-023 the lone bill and the blocked bill equal the examples", () => {
    const solo = person("per_solo0001", { role: "finance_lead", scope: { kind: "organisation" } }, "active", null, "org_solo00001");
    expect(approvalState(demo({ people: [solo], createdBy: solo.id }, "ent_solo00001", "org_solo00001"), solo.id)).toEqual(example("getBill.alone").approval);
    const lotte = person("per_teamlead1", { role: "finance_lead", scope: { kind: "organisation" } }, "active", null, "org_teamco001");
    const teamMember = person("per_teammem1", { role: "member", scope: { kind: "organisation" } }, "active", null, "org_teamco001");
    expect(approvalState(demo({ people: [lotte, teamMember], createdBy: lotte.id }, "ent_team00001", "org_teamco001"), lotte.id)).toEqual(
      example("getBill.blocked-needs-second-finance-lead").approval,
    );
  });
});
