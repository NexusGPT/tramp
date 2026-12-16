/**
 * svc-approvals, the port seams other parts call (round 6), on the real service over the demo seed (world.ts):
 * - handOver (svc-security-roles' deactivatePeople, docs/CORE-SEAMS-V2.md): inside the caller's transaction, the
 *   person's open tasks go to the named person, or to the step's fallback when none is named; never to the item's
 *   requester or creator; decided tasks keep their people.
 * - the payee and the creator a subject passes at submit (svc-pay-backs: requesterPersonId, creatorPersonId): neither
 *   is in any step of that flow, and neither may approve it.
 * - bulkApprove (svc-pay-backs PAY-31): one approve per item, each outcome named, and each flow end tells its subject.
 * Ids SVC-APPROVALS-120 to 129.
 */
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadSession, openDatabase, type CoreDatabase } from "../../../src/core/index.js";
import type { Session } from "../../../src/ports/context.js";
import { areaPort, registerApprovalSubject } from "../../../src/ports/v2/index.js";
import type { Rig } from "../../high-risk/rig.js";
import { approveItem, done, lit, person, refused, SEED, signInCamille, signInMarc, type SignedIn } from "../../high-risk/v2/payables/kit.js";
import { memberSession, needs, publishTree, startWorld, stopWorld } from "./world.js";

type Submit = (input: Record<string, unknown>) => Promise<{ flowId: string; state: string }>;
type Bulk = (input: { session: Session; items: Array<{ subjectType: string; subjectId: string }> }) => Promise<Array<{ subjectId: string; outcome: string; reason?: string }>>;

let rig: Rig;
let db: CoreDatabase;
let camille: SignedIn;
let marc: SignedIn;
let sophie: SignedIn;
let hugo: SignedIn;
let lea: SignedIn;
let theo: SignedIn;
let paul: SignedIn;
let ines: SignedIn;
const told: string[] = [];
const unregister: Array<() => void> = [];

const submit: Submit = (input) => (areaPort("approvals").submit as unknown as Submit)(input);
/** The people of each task of a flow, in step order, each list sorted. */
const steps = (flowId: string) => rig.sql(`SELECT array_to_string(eligible_ids, ',') FROM approval_task WHERE flow_id = ${lit(flowId)} ORDER BY position`).map((r) => (r[0] ?? "").split(",").filter(Boolean).sort());
const ids = (...who: SignedIn[]) => who.map((w) => w.personId).sort();
async function open(subjectType: string, subjectId: string, as: SignedIn = camille, extra: Record<string, unknown> = {}): Promise<{ flowId: string; taskId: string }> {
  const { flowId } = await submit({ session: memberSession(as), subjectType, subjectId, entityId: SEED.aurore, amount: { cents: 70000, currency: "EUR" }, ...extra });
  return { flowId, taskId: rig.sql(`SELECT id FROM approval_task WHERE flow_id = ${lit(flowId)} ORDER BY position LIMIT 1`)[0]![0]! };
}
/** A transaction the test owns, as svc-security-roles' deactivatePeople holds one: committed, or rolled back. */
async function inTx<T>(fn: (c: pg.PoolClient) => Promise<T>, end: "COMMIT" | "ROLLBACK" = "COMMIT"): Promise<T> {
  const c = await db.pool.connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query(end);
    return out;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
const handOver = (from: SignedIn, to: SignedIn | null, tx: pg.PoolClient) => {
  const port = areaPort("approvals");
  expect(typeof port.handOver, "the approvals port registers handOver").toBe("function");
  return port.handOver!({ organisationId: SEED.org, fromPersonId: from.personId, toPersonId: to?.personId ?? null, tx });
};

describe("svc-approvals port seams: handOver, payee and creator, bulkApprove", () => {
  beforeAll(async () => {
    rig = await startWorld("aprseams", {});
    db = openDatabase(rig.env, () => undefined)!;
    camille = await signInCamille(rig);
    marc = await signInMarc(rig);
    sophie = await person(rig, marc, "Sophie Lenaerts", "member", [SEED.aurore]);
    hugo = await person(rig, marc, "Hugo Martens", "member", [SEED.aurore]);
    lea = await person(rig, marc, "Lea Dumont", "member", [SEED.aurore]);
    theo = await person(rig, marc, "Theo Claes", "member", [SEED.aurore]);
    paul = await person(rig, marc, "Paul Renard", "member", [SEED.aurore]);
    ines = await person(rig, marc, "Ines Lambert", "member", [SEED.aurore]);
    await publishTree(rig, marc, "zz_ho", [needs("sophie-paul", [sophie.personId, paul.personId])]);
    await publishTree(rig, marc, "zz_solo", [needs("hugo-theo", [hugo.personId, theo.personId])]);
    await publishTree(rig, marc, "zz_req", [needs("lea-only", [lea.personId])]);
    await publishTree(rig, marc, "zz_payee", [needs("first", [ines.personId, paul.personId, marc.personId]), needs("second", [paul.personId, sophie.personId])]);
    unregister.push(registerApprovalSubject("zz_bulk", { onDecided: async ({ subjectId, flowState }) => void told.push(`${subjectId}:${flowState}`) }));
  }, 300_000);
  afterAll(async () => {
    for (const u of unregister) u();
    await db?.pool.end();
    await stopWorld(rig);
  });

  it("SVC-APPROVALS-120 handOver moves the person's open task to the named person; a decided task keeps its people", async () => {
    const a = await open("zz_ho", "zzh_named00001");
    expect(await inTx((c) => handOver(sophie, ines, c))).toEqual({ moved: 1 });
    expect(steps(a.flowId), "Sophie out, Ines in, Paul kept").toEqual([ids(paul, ines)]);
    refused(await approveItem(rig, sophie, a.flowId, a.taskId), "not_allowed", "Sophie after her hand-over");
    done(await approveItem(rig, ines, a.flowId, a.taskId), "approveItem", "Ines approves the handed task");
    expect(await inTx((c) => handOver(ines, paul, c)), "a decided task is not open").toEqual({ moved: 0 });
    expect(steps(a.flowId)).toEqual([ids(paul, ines)]);
  });

  it("SVC-APPROVALS-121 handOver writes in the caller's transaction: rolled back with it, nothing moved", async () => {
    const b = await open("zz_ho", "zzh_rollback001");
    await inTx((c) => handOver(sophie, ines, c), "ROLLBACK");
    expect(steps(b.flowId)).toEqual([ids(sophie, paul)]);
  });

  it("SVC-APPROVALS-122 handOver with nobody named gives the person's place to the step's fallback (the finance leads), never to the item's requester", async () => {
    const c = await open("zz_solo", "zzs_fallback001");
    expect(await inTx((x) => handOver(hugo, null, x))).toEqual({ moved: 1 });
    const [task] = steps(c.flowId);
    expect(task, "Theo kept").toContain(theo.personId);
    expect(task, "the fallback: Marc").toContain(marc.personId);
    expect(task).not.toContain(hugo.personId);
    expect(task, "Camille asked for it").not.toContain(camille.personId);
  });

  it("SVC-APPROVALS-123 handOver to the item's own requester never makes her an approver of it: the step falls back", async () => {
    const d = await open("zz_req", "zzq_requester01");
    expect(await inTx((x) => handOver(lea, camille, x))).toEqual({ moved: 1 });
    const [task] = steps(d.flowId);
    expect(task, "Camille asked for it").not.toContain(camille.personId);
    expect(task, "the fallback: Marc").toContain(marc.personId);
    refused(await approveItem(rig, camille, d.flowId, d.taskId), "not_allowed", "Camille approves her own item");
  });

  it("SVC-APPROVALS-124 the payee and the creator passed at submit are in no step and approve nothing (a stand-in subject, then a pay-back raised by the payee's manager)", async () => {
    const f = await open("zz_payee", "zzp_payee000001", camille, { requesterPersonId: ines.personId, creatorPersonId: paul.personId });
    expect(steps(f.flowId), "step 1 keeps Marc, step 2 keeps Sophie").toEqual([ids(marc), ids(sophie)]);
    expect(rig.sql(`SELECT requester_id, creator_id FROM approval_flow WHERE id = ${lit(f.flowId)}`)).toEqual([[ines.personId, paul.personId]]);
    refused(await approveItem(rig, ines, f.flowId, f.taskId), "not_allowed", "the payee");
    refused(await approveItem(rig, paul, f.flowId, f.taskId), "not_allowed", "the creator");
    // a pay-back of Ines that her manager Paul raised: the default policy routes to the manager, who is its creator
    rig.sql(`UPDATE person SET reports_to = ${lit(paul.personId)} WHERE id = ${lit(ines.personId)}`);
    const payBackId = "pb_aprseams0001";
    rig.sql(
      `INSERT INTO pay_back (id, organisation_id, entity_id, kind, state, payee_person_id, submitted_by, merchant, amount_cents, amount_currency, purchase_date, source, submitted_at)
       VALUES (${lit(payBackId)}, ${lit(SEED.org)}, ${lit(SEED.aurore)}, 'purchase', 'pending', ${lit(ines.personId)}, ${lit(ines.personId)}, 'Taxi', 4200, 'EUR', '2026-11-14', 'form', now())`,
    );
    const pb = await submit({ session: memberSession(ines), subjectType: "pay_back", subjectId: payBackId, entityId: SEED.aurore, amount: { cents: 4200, currency: "EUR" }, requesterPersonId: ines.personId, creatorPersonId: paul.personId });
    const people = steps(pb.flowId).flat();
    expect(people, "Paul raised it: never its approver").not.toContain(paul.personId);
    expect(people, "Ines is paid: never its approver").not.toContain(ines.personId);
  });

  it("SVC-APPROVALS-125 bulkApprove on the port: one approve per item, each outcome named; each flow end tells its subject once", async () => {
    const port = areaPort("approvals") as unknown as { bulkApprove?: Bulk };
    expect(typeof port.bulkApprove, "the approvals port registers bulkApprove").toBe("function");
    const a = await open("zz_bulk", "zzk_bulk000001");
    const b = await open("zz_bulk", "zzk_bulk000002");
    const own = await open("zz_bulk", "zzk_bulkown001", marc);
    const marcSession = (await loadSession(db, marc.personId))!.session;
    const items = ["zzk_bulk000001", "zzk_bulk000002", "zzk_bulkown001", "zzk_bulknone01"].map((subjectId) => ({ subjectType: "zz_bulk", subjectId }));
    const out = await port.bulkApprove!({ session: marcSession, items });
    expect(out.map((o) => [o.subjectId, o.outcome])).toEqual([
      ["zzk_bulk000001", "approved"],
      ["zzk_bulk000002", "approved"],
      ["zzk_bulkown001", "refused"],
      ["zzk_bulknone01", "skipped"],
    ]);
    expect(out[2]?.reason, "a refusal says why").toBeTruthy();
    expect(told, "one onDecided per flow end").toEqual(["zzk_bulk000001:approved", "zzk_bulk000002:approved"]);
    expect([a, b, own].map((f) => rig.sql(`SELECT state FROM approval_flow WHERE id = ${lit(f.flowId)}`)[0]![0])).toEqual(["approved", "approved", "pending"]);
  });
});
