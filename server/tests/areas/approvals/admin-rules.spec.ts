/**
 * svc-approvals, the admin rules after the independent read of 803886de (plan-v2/review-svc-approvals-tests.md): the
 * removal check on an engine task and on a bill version 2 never opened, the second-person review (every writer of the
 * version, a non-bill policy, one waiting change per policy, the version in force kept while one waits), copy within
 * scope, and ids of another organisation or entity. Real service over the seed. Ids SVC-APPROVALS-090 to 109.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Rig } from "../../high-risk/rig.js";
import { addBill, approveItem, call, done, freshEmail, idOf, lit, person, refused, SEED, signInCamille, signInMarc, SOFIA, type SignedIn } from "../../high-risk/v2/payables/kit.js";
import { openDatabase } from "../../../src/core/index.js";
import { allowMembers, billFixture, memberSession, needs, publishTree, startWorld, stopWorld, submitPayBackAs } from "./world.js";

let rig: Rig;
let camille: SignedIn;
let marc: SignedIn;
let ines: SignedIn;
let paul: SignedIn;
let nora: SignedIn;
const policy = async (policyId: string) => (await call(rig, marc, "getApprovalPoliciesPolicy", { params: { policyId } })).body as { current: { id: string } | null };

describe("svc-approvals admin rules", () => {
  beforeAll(async () => {
    rig = await startWorld("apradmin", { "a90-30000": billFixture("APR-A90", 30000) });
    camille = await signInCamille(rig);
    marc = await signInMarc(rig);
    ines = await person(rig, marc, "Ines Lambert", "member", [SEED.aurore]);
  }, 300_000);
  afterAll(async () => stopWorld(rig));

  // First: no approvals list has opened any bill's flow yet, and no second finance lead may approve in Lumen.
  it("SVC-APPROVALS-090 removal refused for a bill version 2 never opened: Sofia is the only other approver of Marc's Lumen bill", async () => {
    const sofia = await rig.signIn(SOFIA);
    const billId = await addBill(rig, marc, SEED.lumen, "a90-30000");
    expect(rig.sql(`SELECT count(*) FROM approval_flow WHERE subject_id = ${lit(billId)}`), "version 2 never opened it").toEqual([["0"]]);
    const one = await call(rig, marc, "removePerson", { params: { personId: sofia.personId } });
    refused(one, "conflict", "Marc removes Sofia while his Lumen bill waits on her");
    expect(one.text).toContain(billId);
    expect(rig.sql(`SELECT status FROM person WHERE id = ${lit(sofia.personId)}`)).toEqual([["active"]]);
  });

  it("SVC-APPROVALS-096 removal refused for an engine task: Ines is the only approver of Camille's pay-back", async () => {
    await publishTree(rig, marc, "pay_back", [needs("only-ines", [ines.personId])]);
    const f = await submitPayBackAs(rig, memberSession(camille), SEED.aurore, 5500);
    const two = await call(rig, marc, "removePerson", { params: { personId: ines.personId } });
    refused(two, "conflict", "Marc removes Ines while Camille's pay-back waits on her");
    expect(two.text).toContain(f.payBackId);
    expect(rig.sql(`SELECT status FROM person WHERE id = ${lit(ines.personId)}`)).toEqual([["active"]]);
  });

  it("SVC-APPROVALS-095 two removals at once of the bill's two other approvers wait on the organisation's removal lock; one succeeds, one is refused", async () => {
    const sofia = await rig.signIn(SOFIA);
    const lou = await person(rig, marc, "Lou Martens", "member", [SEED.lumen]);
    const other = openDatabase(rig.env, () => undefined)!;
    const holder = await other.pool.connect();
    const lockName = `person-removal:${SEED.org}`;
    try {
      // the test holds the lock the removals take, so both must queue behind it: no timing decides the outcome
      await holder.query(`SELECT pg_advisory_lock(hashtextextended($1, 0))`, [lockName]);
      const both = Promise.all([sofia, lou].map((p) => call(rig, marc, "removePerson", { params: { personId: p.personId } })));
      let waiting = 0;
      for (let i = 0; i < 100 && waiting < 2; i += 1) {
        waiting = Number((await holder.query<{ n: string }>(`SELECT count(*)::text AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`)).rows[0]!.n);
        if (waiting < 2) await new Promise((r) => setTimeout(r, 100));
      }
      expect(waiting, "both removals wait on the organisation's removal lock").toBe(2);
      await holder.query(`SELECT pg_advisory_unlock(hashtextextended($1, 0))`, [lockName]);
      const [x, y] = await both;
      expect([x!.status, y!.status].sort(), `one of the two stays: ${x!.status} ${x!.text.slice(0, 120)} | ${y!.status} ${y!.text.slice(0, 120)}`).toEqual([200, 409]);
    } finally {
      holder.release();
      await other.close();
    }
    expect(Number(rig.sql(`SELECT count(*) FROM person WHERE id IN (${lit(sofia.personId)}, ${lit(lou.personId)}) AND status = 'active'`)[0]![0])).toBe(1);
  });

  it("SVC-APPROVALS-091 review: every writer of the version is refused (the first writer, an editor who sent it), the policy's creator who wrote nothing may review; the version in force stays while it waits; one waiting change per policy", async () => {
    paul = await person(rig, marc, "Paul Renard", "finance_lead", "organisation");
    nora = await person(rig, marc, "Nora Delcourt", "finance_lead", "organisation");
    done(await call(rig, marc, "updateApprovalSettings", { body: { policyChangeReview: true } }), "updateApprovalSettings", "review on");
    const created = await call(rig, marc, "createPolicy", { body: { entityId: SEED.aurore, subjectType: "cash_transfer", programId: null, startFrom: "empty" } });
    const policyId = idOf(created.body, "approval_policy", "createPolicy");
    const draft = (who: SignedIn, id: string) => call(rig, who, "saveDraft", { params: { policyId }, body: { tree: { nodes: [needs(id, [camille.personId])] }, baseVersion: null } });
    const send = (who: SignedIn) => call(rig, who, "publishPolicy", { params: { policyId }, body: { baseVersion: null, changeNote: "test" } });
    done(await draft(paul, "by-paul"), "saveDraft", "Paul writes the first draft");
    done(await draft(nora, "edited-by-nora"), "saveDraft", "Nora edits it");
    const sent = await send(nora);
    done(sent, "publishPolicy", "Nora sends it");
    expect(sent.text, "a money subject's change waits").toContain("waiting_review");
    expect((await policy(policyId)).current, "nothing in force while it waits").toBeNull();
    done(await draft(marc, "another"), "saveDraft", "Marc drafts another change");
    refused(await send(marc), "conflict", "a second change while one waits");
    const versionId = rig.sql(`SELECT id FROM approval_policy_version WHERE policy_id = ${lit(policyId)} AND state = 'waiting_review'`)[0]![0]!;
    const review = (who: SignedIn) => call(rig, who, "reviewPolicyChange", { params: { policyId, versionId }, body: { verdict: "approve", note: "checked" } });
    refused(await review(paul), "not_allowed", "Paul, its first writer");
    refused(await review(nora), "not_allowed", "Nora, who edited and sent it");
    done(await review(marc), "reviewPolicyChange", "Marc created the policy but wrote nothing of this version");
    expect((await policy(policyId)).current?.id).toBe(versionId);
    // switching review off is itself a change another admin approves (SVC-097): Marc asks, Paul approves
    done(await call(rig, marc, "updateApprovalSettings", { body: { policyChangeReview: false } }), "updateApprovalSettings", "Marc asks review off");
    done(await call(rig, paul, "updateApprovalSettings", { body: { policyChangeReview: false } }), "updateApprovalSettings", "Paul approves review off");
  });

  it("SVC-APPROVALS-092 copy and create stay inside the caller's entities: an Aurore-only person gets not_found for Lumen, and nothing is written", async () => {
    const release = allowMembers(["manage_approvals"]);
    try {
      const { policyId } = await publishTree(rig, marc, "pay_back", [needs("only-marc", [marc.personId])]);
      const before = rig.sql(`SELECT count(*) FROM approval_policy`);
      refused(await call(rig, camille, "copyPolicy", { params: { policyId }, body: { entityIds: [SEED.lumen] } }), "not_found", "Camille copies to Lumen");
      refused(await call(rig, camille, "createPolicy", { body: { entityId: SEED.lumen, subjectType: "trip", programId: null, startFrom: "empty" } }), "not_found", "Camille creates for Lumen");
      expect(rig.sql(`SELECT count(*) FROM approval_policy`)).toEqual(before);
    } finally {
      release();
    }
  });

  it("SVC-APPROVALS-093 ids of another organisation answer not_found, and nothing changes: an approval, a task, a policy, a delegation", async () => {
    await publishTree(rig, marc, "pay_back", [needs("only-marc", [marc.personId])]);
    const f = await submitPayBackAs(rig, memberSession(ines), SEED.aurore, 4100);
    const { policyId } = await publishTree(rig, marc, "pay_back", [needs("only-marc", [marc.personId])]);
    done(await call(rig, marc, "setDelegation", { params: { personId: marc.personId }, body: { delegateId: paul.personId, startsOn: "2026-11-20", endsOn: "2026-11-25", followCalendar: false } }), "setDelegation", "a delegation");
    const delegationId = rig.sql(`SELECT id FROM delegation WHERE person_id = ${lit(marc.personId)} AND state = 'scheduled'`)[0]![0]!;
    const anna = await rig.signUp({ email: freshEmail("apr93-anna"), personName: "Anna Other", organisationName: "Other Org 93", firstEntityName: "Other Org 93" });
    refused(await approveItem(rig, anna, f.flowId, f.taskIds[0]!), "not_found", "approve another organisation's flow");
    refused(await call(rig, anna, "chooseApprover", { params: { flowId: f.flowId, taskId: f.taskIds[0]! }, body: { personId: anna.personId } }), "not_found", "a task route");
    refused(await call(rig, anna, "getApprovalPoliciesPolicy", { params: { policyId } }), "not_found", "read the policy");
    refused(await call(rig, anna, "saveDraft", { params: { policyId }, body: { tree: { nodes: [] }, baseVersion: null } }), "not_found", "write the policy");
    refused(await call(rig, anna, "endDelegation", { params: { delegationId } }), "not_found", "end the delegation");
    expect(rig.sql(`SELECT state FROM approval_flow WHERE id = ${lit(f.flowId)}`)).toEqual([["pending"]]);
    expect(rig.sql(`SELECT state FROM delegation WHERE id = ${lit(delegationId)}`)).toEqual([["scheduled"]]);
    expect(rig.sql(`SELECT count(*) FROM approval_policy_version WHERE policy_id = ${lit(policyId)} AND state = 'draft'`)).toEqual([["0"]]);
  });

  it("SVC-APPROVALS-094 out of scope in the organisation: Camille (Aurore) approving a Lumen pay-back answers not_found, nothing written", async () => {
    const max = await person(rig, marc, "Max Lumen", "member", [SEED.lumen]);
    const lumen = { personId: max.personId, organisationId: SEED.org, access: { role: "member" as const, scope: { kind: "entities" as const, entityIds: [SEED.lumen] } }, loneMode: false, entityIds: [SEED.lumen] };
    const f = await submitPayBackAs(rig, lumen, SEED.lumen, 2200);
    refused(await approveItem(rig, camille, f.flowId, f.taskIds[0]!), "not_found", "Camille approves a Lumen pay-back");
    expect(rig.sql(`SELECT count(*) FROM approval WHERE flow_id = ${lit(f.flowId)}`)).toEqual([["0"]]);
  });

  it("SVC-APPROVALS-097 with review on, switching it off is a change another admin approves, and the setting never changes while a policy change waits", async () => {
    if (!paul) paul = await person(rig, marc, "Paul Renard", "finance_lead", "organisation"); // runs alone too (-t)
    const settings = async () => (await call(rig, marc, "getApprovalSettings")).body as { policyChangeReview: boolean; pendingReviewOff: { requestedBy: string } | null };
    const off = (who: SignedIn) => call(rig, who, "updateApprovalSettings", { body: { policyChangeReview: false } });
    done(await call(rig, marc, "updateApprovalSettings", { body: { policyChangeReview: true } }), "updateApprovalSettings", "review on");
    const created = await call(rig, marc, "createPolicy", { body: { entityId: SEED.aurore, subjectType: "customer_invoice", programId: null, startFrom: "empty" } });
    const policyId = idOf(created.body, "approval_policy", "createPolicy");
    done(await call(rig, paul, "saveDraft", { params: { policyId }, body: { tree: { nodes: [needs("p", [camille.personId])] }, baseVersion: null } }), "saveDraft", "Paul drafts");
    done(await call(rig, paul, "publishPolicy", { params: { policyId }, body: { baseVersion: null, changeNote: "test" } }), "publishPolicy", "Paul sends it for review");
    refused(await off(marc), "conflict", "review switched off while a policy change waits");
    const versionId = rig.sql(`SELECT id FROM approval_policy_version WHERE policy_id = ${lit(policyId)} AND state = 'waiting_review'`)[0]![0]!;
    done(await call(rig, marc, "reviewPolicyChange", { params: { policyId, versionId }, body: { verdict: "approve", note: "ok" } }), "reviewPolicyChange", "Marc reviews it");
    const asksBefore = rig.sql(`SELECT id FROM event_log WHERE action = 'approvals.review_off_requested' AND record_id = ${lit(SEED.org)}`).map((r) => r[0]!);
    done(await off(marc), "updateApprovalSettings", "Marc asks to switch review off");
    const marcAsk = rig.sql(`SELECT id FROM event_log WHERE action = 'approvals.review_off_requested' AND record_id = ${lit(SEED.org)}`).map((r) => r[0]!).filter((id) => !asksBefore.includes(id));
    expect(marcAsk.length, "Marc's one ask").toBe(1);
    expect(await settings(), "still on: another admin must approve").toMatchObject({ policyChangeReview: true, pendingReviewOff: { requestedBy: marc.personId } });
    done(await off(marc), "updateApprovalSettings", "Marc asks again");
    expect((await settings()).policyChangeReview, "his own second ask is no approval").toBe(true);
    done(await off(paul), "updateApprovalSettings", "Paul approves the switch");
    // in the same second as Marc's ask: Paul's row names the ask it applies, so the order of random ids decides nothing
    expect(Number(rig.sql(`SELECT count(*) FROM event_log WHERE action = 'approvals.review_off_applied' AND person_id = ${lit(paul.personId)} AND detail->>'requested' = ${lit(marcAsk[0]!)}`)[0]![0]), "Paul's applied row names Marc's ask").toBe(1);
    expect(await settings()).toMatchObject({ policyChangeReview: false, pendingReviewOff: null });
  });

  it("SVC-APPROVALS-098 two editors: a first draft may name no base; after that each draft and publish names the version in force, and a stale one conflicts", async () => {
    const created = await call(rig, marc, "createPolicy", { body: { entityId: SEED.aurore, subjectType: "trip", programId: null, startFrom: "empty" } });
    const policyId = idOf(created.body, "approval_policy", "createPolicy");
    const draft = (who: SignedIn, id: string, baseVersion: number | null) => call(rig, who, "saveDraft", { params: { policyId }, body: { tree: { nodes: [needs(id, [camille.personId])] }, baseVersion } });
    const publish = (who: SignedIn, baseVersion: number | null) => call(rig, who, "publishPolicy", { params: { policyId }, body: { baseVersion, changeNote: "test" } });
    done(await draft(marc, "first", null), "saveDraft", "the first draft names no base");
    done(await publish(marc, null), "publishPolicy", "version 1");
    done(await draft(marc, "marc-v2", 1), "saveDraft", "Marc drafts from version 1");
    done(await publish(marc, 1), "publishPolicy", "version 2");
    refused(await draft(paul, "paul-from-v1", 1), "conflict", "Paul drafts from version 1, which Marc replaced");
    refused(await draft(paul, "paul-no-base", null), "conflict", "Paul names no base");
    done(await draft(paul, "paul-from-v2", 2), "saveDraft", "Paul drafts from version 2");
  });

  it("SVC-APPROVALS-099 another company of the organisation: an Aurore-only admin gets not_found writing, publishing or reviewing Lumen's policy, or on a Lumen task; nothing changes", async () => {
    // runs alone too (a mutation run picks it with -t): the two finance leads of SVC-091 when it did not run
    if (!paul) paul = await person(rig, marc, "Paul Renard", "finance_lead", "organisation");
    if (!nora) nora = await person(rig, marc, "Nora Delcourt", "finance_lead", "organisation");
    // a waiting Lumen change, written by Paul (Marc reviews it at the end)
    done(await call(rig, marc, "updateApprovalSettings", { body: { policyChangeReview: true } }), "updateApprovalSettings", "review on");
    const created = await call(rig, marc, "createPolicy", { body: { entityId: SEED.lumen, subjectType: "cash_transfer", programId: null, startFrom: "empty" } });
    const waitingPolicy = idOf(created.body, "approval_policy", "createPolicy");
    done(await call(rig, paul, "saveDraft", { params: { policyId: waitingPolicy }, body: { tree: { nodes: [needs("p", [marc.personId])] }, baseVersion: null } }), "saveDraft", "Paul drafts");
    done(await call(rig, paul, "publishPolicy", { params: { policyId: waitingPolicy }, body: { baseVersion: null, changeNote: "test" } }), "publishPolicy", "Paul sends it");
    const versionId = rig.sql(`SELECT id FROM approval_policy_version WHERE policy_id = ${lit(waitingPolicy)} AND state = 'waiting_review'`)[0]![0]!;
    const zoe = await person(rig, marc, "Zoe Lumen", "member", [SEED.lumen]);
    const lumen = { personId: zoe.personId, organisationId: SEED.org, access: { role: "member" as const, scope: { kind: "entities" as const, entityIds: [SEED.lumen] } }, loneMode: false, entityIds: [SEED.lumen] };
    const f = await submitPayBackAs(rig, lumen, SEED.lumen, 3300);
    const versionsBefore = rig.sql(`SELECT id, state FROM approval_policy_version WHERE policy_id IN ('apol_lumenpb01', ${lit(waitingPolicy)}) ORDER BY id`);
    const release = allowMembers(["manage_approvals", "review_policy_change"]);
    try {
      const policyId = "apol_lumenpb01";
      refused(await call(rig, camille, "saveDraft", { params: { policyId }, body: { tree: { nodes: [needs("x", [camille.personId])] }, baseVersion: 1 } }), "not_found", "Camille drafts Lumen's pay-back policy");
      refused(await call(rig, camille, "publishPolicy", { params: { policyId }, body: { baseVersion: 1, changeNote: "x" } }), "not_found", "Camille publishes it");
      refused(await call(rig, camille, "reviewPolicyChange", { params: { policyId: waitingPolicy, versionId }, body: { verdict: "approve", note: "x" } }), "not_found", "Camille reviews a Lumen change");
      refused(await call(rig, camille, "chooseApprover", { params: { flowId: f.flowId, taskId: f.taskIds[0]! }, body: { personId: marc.personId } }), "not_found", "Camille on a Lumen task");
    } finally {
      release();
    }
    expect(rig.sql(`SELECT id, state FROM approval_policy_version WHERE policy_id IN ('apol_lumenpb01', ${lit(waitingPolicy)}) ORDER BY id`)).toEqual(versionsBefore);
    done(await call(rig, marc, "reviewPolicyChange", { params: { policyId: waitingPolicy, versionId }, body: { verdict: "approve", note: "ok" } }), "reviewPolicyChange", "Marc reviews it");
    done(await call(rig, marc, "updateApprovalSettings", { body: { policyChangeReview: false } }), "updateApprovalSettings", "Marc asks review off");
    done(await call(rig, nora, "updateApprovalSettings", { body: { policyChangeReview: false } }), "updateApprovalSettings", "Nora approves review off");
  });
});
