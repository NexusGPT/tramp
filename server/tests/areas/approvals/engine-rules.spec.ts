/**
 * svc-approvals, the engine's people rules after the independent read of 803886de (plan-v2/review-svc-approvals-tests.md):
 * the default pay-back policy, a two-step flow end to end, one person one step, the creator as a delegate, acts_for,
 * the delegation's dates, the fallback group, lone mode, and who may set a delegation. Real service over the seed.
 * Ids SVC-APPROVALS-070 to SVC-APPROVALS-089.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Rig } from "../../high-risk/rig.js";
import { approveItem, call, done, freshEmail, lit, person, refused, runAreaJobs, SEED, signInCamille, signInMarc, type SignedIn } from "../../high-risk/v2/payables/kit.js";
import { allowMembers, memberSession, needs, publishTree, startWorld, stopWorld, submitPayBackAs } from "./world.js";

let rig: Rig;
let camille: SignedIn;
let marc: SignedIn;
let ines: SignedIn;
let paul: SignedIn;
let nora: SignedIn;
const state = (flowId: string) => rig.sql(`SELECT state FROM approval_flow WHERE id = ${lit(flowId)}`)[0]![0]!;
const tasks = (flowId: string) => rig.sql(`SELECT state FROM approval_task WHERE flow_id = ${lit(flowId)} ORDER BY position`).map((r) => r[0]!);
const leadSession = (who: SignedIn) => ({ personId: who.personId, organisationId: SEED.org, access: { role: "finance_lead" as const, scope: { kind: "organisation" as const } }, loneMode: false, entityIds: [SEED.aurore, SEED.lumen, SEED.cobalt] });
const delegate = (from: SignedIn, to: SignedIn, startsOn: string, endsOn: string) =>
  call(rig, marc, "setDelegation", { params: { personId: from.personId }, body: { delegateId: to.personId, startsOn, endsOn, followCalendar: false } });

describe("svc-approvals engine people rules", () => {
  beforeAll(async () => {
    rig = await startWorld("aprrules", {});
    camille = await signInCamille(rig);
    marc = await signInMarc(rig);
    ines = await person(rig, marc, "Ines Lambert", "member", [SEED.aurore]);
    paul = await person(rig, marc, "Paul Renard", "finance_lead", "organisation");
    nora = await person(rig, marc, "Nora Delcourt", "finance_lead", "organisation");
  }, 300_000);
  afterAll(async () => stopWorld(rig));

  it("SVC-APPROVALS-070 the default pay-back policy is the requester's manager (no Aurore pay-back policy is published yet)", async () => {
    rig.sql(`UPDATE person SET reports_to = ${lit(camille.personId)} WHERE id = ${lit(ines.personId)}`);
    const { taskIds } = await submitPayBackAs(rig, memberSession(ines), SEED.aurore, 4200);
    expect(rig.sql(`SELECT array_to_string(eligible_ids, ',') FROM approval_task WHERE id = ${lit(taskIds[0]!)}`)).toEqual([[camille.personId]]);
    rig.sql(`UPDATE person SET reports_to = NULL WHERE id = ${lit(ines.personId)}`);
  });

  it("SVC-APPROVALS-071 a two-step engine flow: the creator is refused, step 1 leaves the flow pending, step 2 by another person approves it", async () => {
    await publishTree(rig, marc, "pay_back", [needs("first", [camille.personId, marc.personId]), needs("second", [camille.personId, marc.personId])]);
    const f = await submitPayBackAs(rig, memberSession(ines), SEED.aurore, 12000);
    refused(await approveItem(rig, ines, f.flowId, f.taskIds[0]!), "not_allowed", "Ines approves her own pay-back");
    done(await approveItem(rig, camille, f.flowId, f.taskIds[0]!), "approveItem", "Camille gives step 1");
    expect([state(f.flowId), tasks(f.flowId)]).toEqual(["pending", ["approved", "waiting"]]);
    refused(await approveItem(rig, camille, f.flowId, f.taskIds[1]!), "not_allowed", "Camille gives step 2 too (one person, one step)");
    done(await approveItem(rig, marc, f.flowId, f.taskIds[1]!), "approveItem", "Marc gives step 2");
    expect([state(f.flowId), tasks(f.flowId)]).toEqual(["approved", ["approved", "approved"]]);
  });

  it("SVC-APPROVALS-072 Marc's delegate Nora never approves her own pay-back; Marc does", async () => {
    await publishTree(rig, marc, "pay_back", [needs("only-marc", [marc.personId])]);
    done(await delegate(marc, nora, "2026-11-17", "2026-11-30"), "setDelegation", "Marc delegates to Nora");
    const f = await submitPayBackAs(rig, leadSession(nora), SEED.aurore, 8420);
    refused(await approveItem(rig, nora, f.flowId, f.taskIds[0]!), "not_allowed", "Nora, as Marc's delegate, approves her own pay-back");
    done(await approveItem(rig, marc, f.flowId, f.taskIds[0]!), "approveItem", "control: Marc approves it");
  });

  it("SVC-APPROVALS-073 a delegate who acts for the requester is refused; without the acts_for link the same delegate approves", async () => {
    done(await delegate(marc, paul, "2026-11-17", "2026-11-30"), "setDelegation", "Marc delegates to Paul");
    rig.sql(`INSERT INTO acts_for (organisation_id, assistant_id, for_person_id, created_by, created_at) VALUES (${lit(SEED.org)}, ${lit(paul.personId)}, ${lit(ines.personId)}, ${lit(marc.personId)}, now())`);
    const f = await submitPayBackAs(rig, memberSession(ines), SEED.aurore, 3100);
    refused(await approveItem(rig, paul, f.flowId, f.taskIds[0]!), "not_allowed", "Paul acts for Ines and approves her pay-back as Marc's delegate");
    rig.sql(`DELETE FROM acts_for WHERE assistant_id = ${lit(paul.personId)}`);
    done(await approveItem(rig, paul, f.flowId, f.taskIds[0]!), "approveItem", "control: Paul, no longer acting for Ines, approves as Marc's delegate");
  });

  it("SVC-APPROVALS-074 a delegate acts only inside the dates: refused the day before the start and the day after the end, allowed on the day", async () => {
    const tryAs = async (startsOn: string, endsOn: string) => {
      done(await delegate(marc, paul, startsOn, endsOn), "setDelegation", `Marc delegates to Paul ${startsOn}..${endsOn}`);
      const f = await submitPayBackAs(rig, memberSession(ines), SEED.aurore, 2500);
      return approveItem(rig, paul, f.flowId, f.taskIds[0]!);
    };
    refused(await tryAs("2026-11-18", "2026-11-30"), "not_allowed", "today (17 Nov) is the day before the start");
    refused(await tryAs("2026-11-01", "2026-11-16"), "not_allowed", "today is the day after the end");
    done(await tryAs("2026-11-17", "2026-11-17"), "approveItem", "today is the delegation's one day");
  });

  it("SVC-APPROVALS-075 the fallback group of the approval settings takes a step left empty by rule 1", async () => {
    rig.sql(`INSERT INTO people_group (id, organisation_id, name) VALUES ('pgp_aprfallback01', ${lit(SEED.org)}, 'Approvers of last resort')`);
    rig.sql(`INSERT INTO group_person (organisation_id, group_id, person_id) VALUES (${lit(SEED.org)}, 'pgp_aprfallback01', ${lit(nora.personId)})`);
    done(await call(rig, marc, "updateApprovalSettings", { body: { fallbackGroupId: "pgp_aprfallback01" } }), "updateApprovalSettings", "the fallback group");
    await publishTree(rig, marc, "pay_back", [needs("only-ines", [ines.personId])]);
    const { taskIds } = await submitPayBackAs(rig, memberSession(ines), SEED.aurore, 1900);
    expect(rig.sql(`SELECT array_to_string(eligible_ids, ',') FROM approval_task WHERE id = ${lit(taskIds[0]!)}`), "Nora (the group), not the finance leads").toEqual([[nora.personId]]);
    done(await call(rig, marc, "updateApprovalSettings", { body: { fallbackGroupId: null } }), "updateApprovalSettings", "back to the finance leads");
  });

  it("SVC-APPROVALS-076 lone mode: the one person of an organisation approves their own pay-back", async () => {
    const solo = await rig.signUp({ email: freshEmail("apr76-solo"), personName: "Noa Solo", organisationName: "Solo Atelier 76", firstEntityName: "Solo Atelier 76" });
    const entityId = solo.me.entitiesInScope[0]!.id;
    const session = { personId: solo.personId, organisationId: solo.me.organisation.id, access: { role: "finance_lead" as const, scope: { kind: "organisation" as const } }, loneMode: true, entityIds: [entityId] };
    const f = await submitPayBackAs(rig, session, entityId, 7000);
    done(await approveItem(rig, solo, f.flowId, f.taskIds[0]!), "approveItem", "Noa approves alone");
    expect(state(f.flowId)).toBe("approved");
  });

  it("SVC-APPROVALS-077 delegation rights follow the settings: admins only refuses a member's own; each person allows it but not another's", async () => {
    const release = allowMembers(["manage_approvals"]);
    try {
      const own = () => call(rig, camille, "setDelegation", { params: { personId: camille.personId }, body: { delegateId: ines.personId, startsOn: "2026-11-20", endsOn: "2026-11-25", followCalendar: false } });
      done(await call(rig, marc, "updateApprovalSettings", { body: { delegationManagedBy: "admins" } }), "updateApprovalSettings", "admins only");
      refused(await own(), "not_allowed", "Camille sets her own delegation under admins only");
      done(await call(rig, marc, "updateApprovalSettings", { body: { delegationManagedBy: "each_person" } }), "updateApprovalSettings", "each person");
      done(await own(), "setDelegation", "Camille sets her own");
      refused(await call(rig, camille, "setDelegation", { params: { personId: ines.personId }, body: { delegateId: camille.personId, startsOn: "2026-11-20", endsOn: "2026-11-25", followCalendar: false } }), "not_allowed", "Camille sets Ines's");
    } finally {
      release();
    }
  });

  it("SVC-APPROVALS-078 a delegation still marked active after its end date gives no right; the delegations job ends it and starts one whose day has come", async () => {
    await publishTree(rig, marc, "pay_back", [needs("only-nora", [nora.personId])]);
    rig.sql(`UPDATE delegation SET state = 'inactive' WHERE person_id = ${lit(nora.personId)}`);
    rig.sql(`INSERT INTO delegation (id, organisation_id, person_id, delegate_id, starts_on, ends_on, source, state, set_by, follow_calendar)
      VALUES ('dlg_aprended0001', ${lit(SEED.org)}, ${lit(nora.personId)}, ${lit(paul.personId)}, '2026-11-01', '2026-11-16', 'person', 'active', ${lit(marc.personId)}, false),
             ('dlg_aprtoday00001', ${lit(SEED.org)}, ${lit(marc.personId)}, ${lit(paul.personId)}, '2026-11-17', '2026-11-30', 'person', 'scheduled', ${lit(marc.personId)}, false)`);
    const f = await submitPayBackAs(rig, memberSession(ines), SEED.aurore, 2100);
    refused(await approveItem(rig, paul, f.flowId, f.taskIds[0]!), "not_allowed", "Paul, Nora's delegate until 16 Nov, on 17 Nov");
    await runAreaJobs(rig, "approvals", "2026-11-17");
    expect(rig.sql(`SELECT id, state FROM delegation WHERE id IN ('dlg_aprended0001', 'dlg_aprtoday00001') ORDER BY id`)).toEqual([["dlg_aprended0001", "inactive"], ["dlg_aprtoday00001", "active"]]);
  });

  it("SVC-APPROVALS-079 ending, skipping and unskipping a delegation follow the same rights: admins only refuses a member; each person their own, never another's", async () => {
    rig.sql(`INSERT INTO delegation (id, organisation_id, person_id, delegate_id, starts_on, ends_on, source, state, set_by, follow_calendar)
      VALUES ('dlg_aprcamille001', ${lit(SEED.org)}, ${lit(camille.personId)}, ${lit(ines.personId)}, '2026-11-20', '2026-11-25', 'person', 'scheduled', ${lit(marc.personId)}, false),
             ('dlg_aprines00001', ${lit(SEED.org)}, ${lit(ines.personId)}, ${lit(camille.personId)}, '2026-11-20', '2026-11-25', 'person', 'scheduled', ${lit(marc.personId)}, false)`);
    const act = (op: "endDelegation" | "skipDelegation" | "unskipDelegation", delegationId: string) => call(rig, camille, op, { params: { delegationId } });
    const stateOf = (id: string) => rig.sql(`SELECT state FROM delegation WHERE id = ${lit(id)}`)[0]![0];
    done(await call(rig, marc, "updateApprovalSettings", { body: { delegationManagedBy: "admins" } }), "updateApprovalSettings", "admins only");
    refused(await act("skipDelegation", "dlg_aprcamille001"), "not_allowed", "Camille skips her own under admins only");
    done(await call(rig, marc, "updateApprovalSettings", { body: { delegationManagedBy: "each_person" } }), "updateApprovalSettings", "each person");
    refused(await act("endDelegation", "dlg_aprines00001"), "not_allowed", "Camille ends Ines's");
    done(await act("skipDelegation", "dlg_aprcamille001"), "skipDelegation", "Camille skips her own");
    expect(stateOf("dlg_aprcamille001")).toBe("skipped");
    refused(await act("skipDelegation", "dlg_aprcamille001"), "conflict", "a skipped delegation skipped again");
    done(await act("unskipDelegation", "dlg_aprcamille001"), "unskipDelegation", "Camille unskips it");
    expect(stateOf("dlg_aprcamille001")).toBe("scheduled");
    done(await act("endDelegation", "dlg_aprcamille001"), "endDelegation", "Camille ends it");
    expect([stateOf("dlg_aprcamille001"), stateOf("dlg_aprines00001")]).toEqual(["inactive", "scheduled"]);
  });
});
