/**
 * svc-approvals, the pure rules (no database): conditions (APR-17), when a step is met (APR-04), who may act on a
 * task (rule 1, rule 15), and the tree checks of rule 11. Ids SVC-APPROVALS-040 to SVC-APPROVALS-059.
 */
import { describe, expect, it } from "vitest";
import { conditionHolds, eligibleFor, stepMet } from "../../../src/areas/approvals/domain/rules.js";
import { treeProblems } from "../../../src/areas/approvals/domain/tree.js";

const P = (n: number) => `per_rules${String(n).padStart(6, "0")}`;
const eur = (cents: number) => ({ amount: { cents, currency: "EUR" } });

describe("svc-approvals pure rules", () => {
  it("SVC-APPROVALS-040 APR-17 between [50000, open] holds for €500.00 and not €499.99; greater is strict", () => {
    const atLeast = { field: "amount", operator: "between" as const, value: [50000, null] };
    expect([conditionHolds(atLeast, eur(50000)), conditionHolds(atLeast, eur(49999))]).toEqual([true, false]);
    expect(conditionHolds({ field: "amount", operator: "greater", value: 50000 }, eur(50000))).toBe(false);
    expect(conditionHolds({ field: "supplier", operator: "is_not_set" }, { supplier: "" })).toBe(true);
  });

  it("SVC-APPROVALS-041 APR-04 require_all needs everyone, require_any one, several its count", () => {
    expect([stepMet("require_all", null, [P(1), P(2)], [P(1)]), stepMet("require_all", null, [P(1), P(2)], [P(2), P(1)])]).toEqual([false, true]);
    expect(stepMet("require_any", null, [P(1), P(2)], [P(2)])).toBe(true);
    expect([stepMet("several", 3, [P(1), P(2), P(3)], [P(1), P(2)]), stepMet("several", 3, [P(1), P(2), P(3)], [P(1), P(2), P(3)])]).toEqual([false, true]);
  });

  it("SVC-APPROVALS-042 rule 1 and 15: creator, requester and their assistant are removed; an empty step falls back to the finance leads", () => {
    expect(eligibleFor({ named: [P(1), P(2), P(3)], creatorId: P(1), requesterId: P(2), actsForRequester: [P(3)], fallback: [P(9)] })).toEqual({ eligible: [P(9)], usedFallback: true });
    expect(eligibleFor({ named: [P(1), P(4)], creatorId: P(1), requesterId: P(1), actsForRequester: [], fallback: [P(9)] }).eligible).toEqual([P(4)]);
    expect(eligibleFor({ named: [P(1)], creatorId: P(1), requesterId: P(1), actsForRequester: [], fallback: [P(1)] }).eligible).toEqual([]);
  });

  it("SVC-APPROVALS-043 rule 11: an AI clearance or a timeout may not approve money; a non-money subject may", () => {
    const ai = { nodes: [{ id: "ai-1", kind: "ai_clearance", onPass: "approve" }] };
    const timeout = { nodes: [{ id: "t-1", kind: "require_approval", mode: "require_any", approvers: [{ kind: "person", personId: P(1) }], timeoutDays: 2, onTimeout: "approve" }] };
    expect(treeProblems(ai, "bill").map((p) => p.problem).join()).toContain("ai-1");
    expect(treeProblems(timeout, "pay_back").map((p) => p.problem).join()).toContain("t-1");
    expect([treeProblems(ai, "trip"), treeProblems(timeout, "trip")]).toEqual([[], []]);
  });

  it("SVC-APPROVALS-044 a tree shape error names its node; a several step needs its count", () => {
    expect(treeProblems({ nodes: [{ id: "bad-node", kind: "require_approval", mode: "require_any", approvers: [] }] }, "bill")[0]?.problem).toContain("bad-node");
    expect(treeProblems({ nodes: [{ id: "s", kind: "require_approval", mode: "several", approvers: [{ kind: "role", role: "finance_lead" }] }] }, "trip")[0]?.problem).toContain("how many");
  });
});
