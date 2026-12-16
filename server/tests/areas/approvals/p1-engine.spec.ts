/**
 * svc-approvals, the P1 rows of docs/spec/approvals.md section 3 that the policy engine shows (APR-01, 02, 04, 08,
 * 17, 35), on the real service over the demo seed (world.ts). Pay-backs open their flow through the approvals port,
 * as the pay-backs part calls it. Each test is named by its row id and asserts that row's "Check that can fail".
 * Ids SVC-APPROVALS-020 to SVC-APPROVALS-039.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerSubjectType, type SubjectTypeDeclaration } from "../../../src/areas/approvals/domain/subjects.js";
import { areaPort } from "../../../src/ports/v2/index.js";
import type { Rig } from "../../high-risk/rig.js";
import { addBill, approveItem, call, done, idOf, person, refused, SEED, signInCamille, signInMarc, SOFIA, taskOf, type SignedIn } from "../../high-risk/v2/payables/kit.js";
import { billFixture, startWorld, stopWorld, submitPayBack, taskStates } from "./world.js";

let rig: Rig;
let camille: SignedIn;
let marc: SignedIn;
let ines: SignedIn;
type Node = Record<string, unknown>;
const needs = (id: string, personIds: string[], extra: Node = {}): Node => ({ id, kind: "require_approval", mode: "require_any", approvers: personIds.map((personId) => ({ kind: "person", personId })), ...extra });
const policyOf = async (policyId: string) => (await call(rig, marc, "getApprovalPoliciesPolicy", { params: { policyId } })).body as { current: { id: string; number: number; tree: { nodes: Node[] } } | null };

/** Publishes `nodes` as the Aurore policy of a subject type, on top of its current version. */
async function publish(subjectType: string, nodes: Node[]): Promise<string> {
  const created = await call(rig, marc, "createPolicy", { body: { entityId: SEED.aurore, subjectType, programId: null, startFrom: "empty" } });
  done(created, "createPolicy", `the Aurore ${subjectType} policy`);
  const policyId = idOf(created.body, "approval_policy", "createPolicy");
  const baseVersion = (await policyOf(policyId)).current?.number ?? null;
  done(await call(rig, marc, "saveDraft", { params: { policyId }, body: { tree: { nodes }, baseVersion } }), "saveDraft", "draft");
  done(await call(rig, marc, "publishPolicy", { params: { policyId }, body: { baseVersion, changeNote: "P1 test" } }), "publishPolicy", "publish");
  return policyId;
}

describe("svc-approvals P1 rows of the policy engine", () => {
  beforeAll(async () => {
    rig = await startWorld("aprengine", { "e35-70000": billFixture("APR-E35", 70000) });
    camille = await signInCamille(rig);
    marc = await signInMarc(rig);
    ines = await person(rig, marc, "Ines Lambert", "member", [SEED.aurore]);
  }, 300_000);
  afterAll(async () => stopWorld(rig));

  it("SVC-APPROVALS-020 APR-01 Aurore's bill and pay-back policies show different steps; editing one leaves the other unchanged", async () => {
    const bills = await publish("bill", [needs("step1", [camille.personId])]);
    const payBacks = await publish("pay_back", [needs("step1", [marc.personId]), needs("step2", [camille.personId])]);
    const before = await policyOf(payBacks);
    expect([(await policyOf(bills)).current?.tree.nodes.length, before.current?.tree.nodes.length]).toEqual([1, 2]);
    await publish("bill", [needs("step1", [marc.personId])]);
    expect((await policyOf(bills)).current?.tree.nodes[0]).toMatchObject({ approvers: [{ personId: marc.personId }] });
    expect(await policyOf(payBacks)).toEqual(before);
  });

  it("SVC-APPROVALS-021 APR-02 a subject type missing creator is refused at start-up with its name", () => {
    const full: SubjectTypeDeclaration = {
      type: "zz_test_item", money: false, conditionFields: ["amount"], restartFields: ["amount"], triggers: ["submitted", "changed"],
      load: async () => null, entity: (r) => r.entityId, amount: (r) => r.amount, requester: (r) => r.requesterId, creator: (r) => r.creatorId,
      summary: () => "Test item", onApproved: "the item moves on", onRejected: "the item stops",
    };
    const { creator: _left, ...noCreator } = full;
    expect(() => registerSubjectType(noCreator as SubjectTypeDeclaration)).toThrow(/zz_test_item.*creator/);
    const unregister = registerSubjectType(full);
    expect(() => registerSubjectType(full), "one declaration per type").toThrow(/zz_test_item/);
    unregister();
  });

  it("SVC-APPROVALS-022 APR-04 a require-all step with Camille and Marc stays open after Camille approves", async () => {
    await publish("pay_back", [{ id: "both", kind: "require_approval", mode: "require_all", approvers: [{ kind: "person", personId: camille.personId }, { kind: "person", personId: marc.personId }] }]);
    const { flowId } = await submitPayBack(rig, ines, 12000);
    const taskId = rig.sql(`SELECT id FROM approval_task WHERE flow_id = '${flowId}'`)[0]![0]!;
    done(await approveItem(rig, camille, flowId, taskId), "approveItem", "Camille approves");
    expect([taskStates(rig, flowId), (await areaPort("approvals").stateOf({ subjectType: "pay_back", subjectId: rig.sql(`SELECT subject_id FROM approval_flow WHERE id = '${flowId}'`)[0]![0]! }))?.state]).toEqual([["waiting"], "pending"]);
    done(await approveItem(rig, marc, flowId, taskId), "approveItem", "Marc approves");
    expect(taskStates(rig, flowId)).toEqual(["approved"]);
  });

  it("SVC-APPROVALS-023 APR-17 a step 'amount at least €500' applies to €500.00 and not to €499.99", async () => {
    await publish("pay_back", [needs("first", [camille.personId]), needs("big", [marc.personId], { condition: { field: "amount", operator: "between", value: [50000, null] } })]);
    const big = await submitPayBack(rig, ines, 50000);
    const small = await submitPayBack(rig, ines, 49999);
    expect([taskStates(rig, big.flowId).length, taskStates(rig, small.flowId).length]).toEqual([2, 1]);
  });

  it("SVC-APPROVALS-024 APR-33 Ines named alone on her own pay-back gets no task; the fallback group (Marc) holds it", async () => {
    await publish("pay_back", [needs("only", [ines.personId])]);
    const { flowId } = await submitPayBack(rig, ines, 8420);
    const eligible = rig.sql(`SELECT array_to_string(eligible_ids, ',') FROM approval_task WHERE flow_id = '${flowId}'`)[0]![0]!;
    expect(eligible.split(",")).toEqual([marc.personId]);
  });

  it("SVC-APPROVALS-025 APR-35 the removal check counts Marc's waiting Lumen bill against removing Sofia (its only other approver), and no longer once Paul joins Lumen", async () => {
    // Lumen: Sofia is its one member; Marc (finance lead) adds the bill. Aurore has Camille and Ines, so it cannot show the rule.
    const sofia = await rig.signIn(SOFIA);
    const billId = await addBill(rig, marc, SEED.lumen, "e35-70000");
    await taskOf(rig, sofia, billId); // the flow is open and Sofia holds its step 1 (rules 2 and 6)
    const blockers = () => areaPort("approvals" as never) as unknown as { removalBlockers(i: { organisationId: string; personId: string }): Promise<{ count: number; subjectIds: string[] }> };
    const before = await blockers().removalBlockers({ organisationId: SEED.org, personId: sofia.personId });
    expect([before.subjectIds.includes(billId), before.count >= 1]).toEqual([true, true]);
    expect((await blockers().removalBlockers({ organisationId: SEED.org, personId: camille.personId })).subjectIds, "Camille (Aurore) is not Lumen's approver").not.toContain(billId);
    const refusal = await call(rig, marc, "removePerson", { params: { personId: sofia.personId } });
    refused(refusal, "conflict", "Marc removes Sofia while his Lumen bill waits on her");
    expect(refusal.text, "the refusal names the bill").toContain(billId);
    done(await call(rig, sofia, "getMe"), "getMe", "Sofia stays active");
    await person(rig, marc, "Paul Renard", "member", [SEED.lumen]);
    expect((await blockers().removalBlockers({ organisationId: SEED.org, personId: sofia.personId })).subjectIds).not.toContain(billId);
  });

  it("SVC-APPROVALS-026 APR-08 a pay-back of Ines routes to her manager Sophie; with no manager set, to the fallback group (Marc)", async () => {
    await publish("pay_back", [{ id: "mgr", kind: "require_approval", mode: "require_any", approvers: [{ kind: "manager" }] }]);
    const sophie = await person(rig, marc, "Sophie Lenaerts", "member", [SEED.aurore]);
    const theo = await person(rig, marc, "Theo Maes", "member", [SEED.aurore]);
    rig.sql(`UPDATE person SET reports_to = '${sophie.personId}' WHERE id = '${ines.personId}'`); // the HR import's field (security-roles writes it)
    const eligible = (flowId: string) => rig.sql(`SELECT array_to_string(eligible_ids, ',') FROM approval_task WHERE flow_id = '${flowId}'`)[0]![0]!.split(",");
    expect(eligible((await submitPayBack(rig, ines, 9900)).flowId), "Ines's manager").toEqual([sophie.personId]);
    expect(eligible((await submitPayBack(rig, theo, 9900)).flowId), "no manager: the fallback group, the finance leads").toEqual([marc.personId]);
  });

  it("SVC-APPROVALS-027 the seeded Aurore bill policy is Aurore's policy in force: create answers it; a later draft names its base version, a stale or missing one conflicts", async () => {
    const created = await call(rig, marc, "createPolicy", { body: { entityId: SEED.aurore, subjectType: "bill", programId: null, startFrom: "empty" } });
    done(created, "createPolicy", "Aurore's bill policy");
    const policyId = idOf(created.body, "approval_policy", "createPolicy");
    expect(policyId, "the seed's policy, not a second one (APR-01)").toBe("apol_aurbills1");
    const tree = { nodes: [needs("only-marc", [marc.personId])] };
    const base = (await policyOf(policyId)).current!.number;
    refused(await call(rig, marc, "saveDraft", { params: { policyId }, body: { tree, baseVersion: 1 } }), "conflict", "a draft from version 1, which another publish replaced");
    refused(await call(rig, marc, "saveDraft", { params: { policyId }, body: { tree, baseVersion: null } }), "conflict", "a draft that names no base, on a policy in force");
    done(await call(rig, marc, "saveDraft", { params: { policyId }, body: { tree, baseVersion: base } }), "saveDraft", "a draft from the version in force");
    refused(await call(rig, marc, "publishPolicy", { params: { policyId }, body: { baseVersion: null, changeNote: "P1 test" } }), "conflict", "a publish that names no base");
    done(await call(rig, marc, "publishPolicy", { params: { policyId }, body: { baseVersion: base, changeNote: "P1 test" } }), "publishPolicy", "publish");
    expect((await policyOf(policyId)).current?.tree.nodes[0]).toMatchObject({ id: "only-marc" });
  });
});
