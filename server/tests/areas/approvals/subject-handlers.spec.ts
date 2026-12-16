/**
 * svc-approvals, the subject's onDecided (core-seams-v2 registerApprovalSubject; svc-bills-pay's payment_release and
 * svc-pay-backs register through it): with a stand-in subject, onDecided runs once per decision, inside the
 * decision's transaction (it sees the uncommitted approval row; another connection does not yet), and a handler
 * that fails (a bank that does not answer) leaves the approval standing. Ids SVC-APPROVALS-060 to 069 and 110 to 115.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approvalSubjectOf, areaPort, registerApprovalSubject, registerAreaPort, type ApprovalSubject } from "../../../src/ports/v2/index.js";
import type { Rig } from "../../high-risk/rig.js";
import { afterCommit, afterCommitLockName, runDueSteps, type ApprovalSubjectWithCommit, type CommittedDecision } from "../../../src/areas/approvals/usecases/after-commit.js";
import { AFTER_COMMIT_LEASE_MINUTES } from "../../../src/areas/approvals/domain/constants.js";
import { openDatabase, type CoreDatabase } from "../../../src/core/index.js";
import { addBill, approveItem, call, done, getBill, lit, refused, runAreaJobs, SEED, signInCamille, signInMarc, taskOf, type SignedIn } from "../../high-risk/v2/payables/kit.js";
import { billFixture, memberSession, needs, publishTree, startWorld, stopWorld } from "./world.js";

let rig: Rig;
let camille: SignedIn;
let marc: SignedIn;
const calls: Array<{ subjectId: string; flowState: string; round: number; inside: number; outside: number }> = [];
const unregister: Array<() => void> = [];
/** The stand-in's after-commit step: what it saw, and a switch to fail its next run (a bank that does not answer). */
const committed: Array<CommittedDecision & { flowStateSeen: string }> = [];
const failNext = new Set<string>();
const withCommit: ApprovalSubjectWithCommit = {
  onDecided: async () => undefined,
  onCommitted: async (d) => {
    if (failNext.delete(d.subjectId)) throw new Error("the bank did not answer");
    const seen = rig.sql(`SELECT state FROM approval_flow WHERE subject_id = ${lit(d.subjectId)}`)[0]?.[0] ?? "none";
    committed.push({ ...d, flowStateSeen: seen });
  },
};
const bothCommitted: string[] = [];
const bothFailsOnDecided: ApprovalSubjectWithCommit = {
  onDecided: async () => {
    throw new Error("the subject's table is locked");
  },
  onCommitted: async (d) => void bothCommitted.push(d.subjectId),
};
let downAttempts = 0;
const alwaysDown: ApprovalSubjectWithCommit = {
  onDecided: async () => undefined,
  onCommitted: async () => {
    downAttempts += 1;
    throw new Error("the bank did not answer");
  },
};
const rowsOf = (subjectId: string) => `SELECT count(*)::int AS n FROM approval WHERE subject_id = ${lit(subjectId)}`;

/** A flow of a stand-in subject that Camille submits: the default policy gives the step to the finance leads (Marc). */
async function open(subjectType: string, subjectId: string): Promise<{ flowId: string; taskId: string }> {
  const { flowId } = await areaPort("approvals").submit({ session: memberSession(camille), subjectType, subjectId, entityId: SEED.aurore, amount: { cents: 70000, currency: "EUR" } });
  return { flowId, taskId: rig.sql(`SELECT id FROM approval_task WHERE flow_id = ${lit(flowId)}`)[0]![0]! };
}

describe("svc-approvals onDecided of a subject", () => {
  beforeAll(async () => {
    rig = await startWorld("aprsubjects", {
      "s64-12000": billFixture("APR-S64A", 12000),
      "s64-14000": billFixture("APR-S64B", 14000),
      "s112-a": billFixture("APR-S112A", 21000),
      "s112-r": billFixture("APR-S112R", 22000),
      "s112-c": billFixture("APR-S112C", 23000),
    });
    camille = await signInCamille(rig);
    marc = await signInMarc(rig);
    unregister.push(
      registerApprovalSubject("zz_release", {
        onDecided: async ({ subjectId, flowState, round, db }: { subjectId: string; flowState: string; round: number; db: pg.PoolClient }) => {
          const inside = (await db.query<{ n: number }>(rowsOf(subjectId))).rows[0]!.n;
          const outside = Number(rig.sql(rowsOf(subjectId))[0]![0]);
          calls.push({ subjectId, flowState, round, inside, outside });
        },
      }),
      registerApprovalSubject("zz_commit", withCommit),
      registerApprovalSubject("zz_both", bothFailsOnDecided),
      registerApprovalSubject("zz_down", alwaysDown),
      registerApprovalSubject("zz_auto", { onDecided: async ({ subjectId, flowState, round }) => void calls.push({ subjectId, flowState, round, inside: -1, outside: -1 }) }),
      registerApprovalSubject("zz_outside", { onDecided: async ({ subjectId, flowState, round }) => void calls.push({ subjectId, flowState, round, inside: -1, outside: -1 }) }),
      registerApprovalSubject("zz_bank_down", {
        onDecided: async ({ subjectId, db }: { subjectId: string; db: pg.PoolClient }) => {
          await db.query(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES ('evt_zzpartial0001', $1, NULL, 'zz.partial', $2, now(), '{}')`, [SEED.org, subjectId]);
          throw new Error("the bank did not answer");
        },
      }),
    );
  }, 300_000);
  afterAll(async () => {
    unregister.forEach((u) => u());
    await stopWorld(rig);
  });

  it("SVC-APPROVALS-060 onDecided runs once per decision, inside its transaction (approve, a second tap, then a reject)", async () => {
    const a = await open("zz_release", "zzr_standin0001");
    done(await approveItem(rig, marc, a.flowId, a.taskId), "approveItem", "Marc approves the release");
    refused(await approveItem(rig, marc, a.flowId, a.taskId), "conflict", "a second tap");
    const b = await open("zz_release", "zzr_standin0002");
    done(await call(rig, marc, "rejectItem", { params: { flowId: b.flowId }, body: { taskId: b.taskId, reason: "Wrong account" } }), "rejectItem", "Marc rejects");
    expect(calls).toEqual([
      { subjectId: "zzr_standin0001", flowState: "approved", round: 1, inside: 1, outside: 0 },
      { subjectId: "zzr_standin0002", flowState: "rejected", round: 1, inside: 1, outside: 0 },
    ]);
  });

  it("SVC-APPROVALS-061 a handler that fails (the bank does not answer) leaves the approval standing; its own write is undone and logged", async () => {
    const c = await open("zz_bank_down", "zzb_standin0001");
    done(await approveItem(rig, marc, c.flowId, c.taskId), "approveItem", "Marc approves while the bank is down");
    expect(rig.sql(`SELECT state FROM approval_flow WHERE id = ${lit(c.flowId)}`)).toEqual([["approved"]]);
    expect(Number(rig.sql(rowsOf("zzb_standin0001"))[0]![0]), "the approval row stays").toBe(1);
    expect(rig.sql(`SELECT count(*) FROM event_log WHERE id = 'evt_zzpartial0001'`), "the handler's own write is undone").toEqual([["0"]]);
    expect(rig.sql(`SELECT detail->>'error' FROM event_log WHERE action = 'approvals.subject_not_told' AND record_id = 'zzb_standin0001'`)).toEqual([["the bank did not answer"]]);
  });

  it("SVC-APPROVALS-062 a flow approved at submission (no step applies) tells its subject once", async () => {
    await publishTree(rig, marc, "zz_auto", [needs("huge-only", [marc.personId], { condition: { field: "amount", operator: "between", value: [100000000, null] } })]);
    const opened = await areaPort("approvals").submit({ session: memberSession(camille), subjectType: "zz_auto", subjectId: "zza_standin0001", entityId: SEED.aurore, amount: { cents: 70000, currency: "EUR" } });
    expect(opened.state).toBe("approved");
    expect(calls.filter((c) => c.subjectId === "zza_standin0001").map((c) => c.flowState)).toEqual(["approved"]);
  });

  it("SVC-APPROVALS-063 an outside step is answered only when it waits now; its answer ends the flow and tells the subject once", async () => {
    await publishTree(rig, marc, "zz_outside", [needs("first", [marc.personId]), { id: "erp", kind: "external", system: "erp", name: "ERP check" }]);
    const { flowId } = await areaPort("approvals").submit({ session: memberSession(camille), subjectType: "zz_outside", subjectId: "zzo_standin0001", entityId: SEED.aurore, amount: { cents: 70000, currency: "EUR" } });
    const [first, erp] = rig.sql(`SELECT id FROM approval_task WHERE flow_id = ${lit(flowId)} ORDER BY position`).map((r) => r[0]!);
    const answer = () => call(rig, marc, "answerOutsideStep", { params: { flowId, taskId: erp! }, body: { action: "approve", note: "ok" } });
    refused(await answer(), "conflict", "the outside step answered while step 1 waits");
    done(await approveItem(rig, marc, flowId, first!), "approveItem", "Marc gives step 1");
    done(await answer(), "answerOutsideStep", "the outside system approves");
    expect(calls.filter((c) => c.subjectId === "zzo_standin0001").map((c) => c.flowState)).toEqual(["approved"]);
  });

  it("SVC-APPROVALS-064 a bill on version 1's rule tells its subject at the flow's end: approved on version 2, rejected on version 1's reject (through the engine)", async () => {
    const bill = approvalSubjectOf("bill") as ApprovalSubject;
    const original = bill.onDecided;
    const told: string[] = [];
    bill.onDecided = async (input) => {
      told.push(`${input.subjectId}:${input.flowState}`);
      return original.call(bill, input);
    };
    try {
      const a = await addBill(rig, camille, SEED.aurore, "s64-12000");
      const t = await taskOf(rig, marc, a);
      done(await approveItem(rig, marc, t.flowId, t.taskId), "approveItem", "Marc approves on version 2");
      const b = await addBill(rig, camille, SEED.aurore, "s64-14000");
      done(await call(rig, marc, "rejectBill", { params: { billId: b }, body: { reason: "Not ours" } }), "rejectBill", "Marc rejects on version 1");
      expect(told).toEqual([`${a}:approved`, `${b}:rejected`]);
      expect(rig.sql(`SELECT verdict, flow_id IS NOT NULL, task_id IS NOT NULL FROM approval WHERE bill_id = ${lit(b)}`), "version 1's reject names its flow and task").toEqual([["rejected", "t", "t"]]);
    } finally {
      bill.onDecided = original;
    }
  });

  /** A zz_commit flow submitted by Camille; the default policy gives its one step to the finance leads (Marc). */
  async function commitFlow(subjectId: string): Promise<{ flowId: string; taskId: string }> {
    const { flowId } = await areaPort("approvals").submit({ session: memberSession(camille), subjectType: "zz_commit", subjectId, entityId: SEED.aurore, amount: { cents: 70000, currency: "EUR" } });
    return { flowId, taskId: rig.sql(`SELECT id FROM approval_task WHERE flow_id = ${lit(flowId)}`)[0]![0]! };
  }
  const q = (s: string) => `'${s.replace(/'/g, "''")}'`; // a decision key is no record id, so not through lit()
  const log = (action: string, key: string) => Number(rig.sql(`SELECT count(*) FROM event_log WHERE action = ${q(action)} AND record_id = ${q(key)}`)[0]![0]);
  /** The decision key: the id of the decision's due row (record = the flow), at most 35 characters (round 4 ruling). */
  const dueKey = (flowId: string) => rig.sql(`SELECT id FROM event_log WHERE action = 'approvals.after_commit_due' AND record_id = ${lit(flowId)} ORDER BY at DESC, id DESC LIMIT 1`)[0]?.[0] ?? "none";
  const runJob = () => runAreaJobs(rig, "approvals", "2026-11-17");

  it("SVC-APPROVALS-065 the after-commit step runs once, after the commit (it sees the flow approved from another connection), with the decision's key", async () => {
    const f = await commitFlow("zzc_standin0001");
    done(await approveItem(rig, marc, f.flowId, f.taskId), "approveItem", "Marc approves");
    const key = dueKey(f.flowId);
    expect([key.length <= 35, /^evt_[0-9a-z]{6,40}$/.test(key)], `a compact key of at most 35 characters: ${key}`).toEqual([true, true]);
    expect(committed.filter((c) => c.subjectId === "zzc_standin0001")).toEqual([{ subjectId: "zzc_standin0001", flowState: "approved", round: 1, decisionKey: key, flowStateSeen: "approved" }]);
    await runJob();
    expect([committed.filter((c) => c.subjectId === "zzc_standin0001").length, log("approvals.after_commit_done", key)], "the job does not run it again").toEqual([1, 1]);
  });

  it("SVC-APPROVALS-066 a step that fails after the commit never undoes the approval; the job runs it again, to success once", async () => {
    const f = await commitFlow("zzc_standin0002");
    failNext.add("zzc_standin0002");
    done(await approveItem(rig, marc, f.flowId, f.taskId), "approveItem", "Marc approves while the bank is down");
    const key = dueKey(f.flowId);
    expect([rig.sql(`SELECT state FROM approval_flow WHERE id = ${lit(f.flowId)}`)[0]![0], log("approvals.after_commit_failed", key), log("approvals.after_commit_done", key)]).toEqual(["approved", 1, 0]);
    expect(Number(rig.sql(`SELECT count(*) FROM approval WHERE flow_id = ${lit(f.flowId)}`)[0]![0]), "the approval stands").toBe(1);
    await runJob();
    await runJob();
    expect([committed.filter((c) => c.subjectId === "zzc_standin0002").length, log("approvals.after_commit_done", key)]).toEqual([1, 1]);
  });

  it("SVC-APPROVALS-067 a process stopped between the commit and the step: the step is left due, and the job picks it up once", async () => {
    const f = await commitFlow("zzc_standin0003");
    let key = "none";
    const other = openDatabase(rig.env, () => undefined)!;
    const holder = await other.pool.connect();
    try {
      // another runner holds the step (as the process that stopped held it): the request's own run skips it
      await holder.query(`SELECT pg_advisory_lock(hashtextextended($1, 0))`, [afterCommitLockName(f.flowId)]);
      done(await approveItem(rig, marc, f.flowId, f.taskId), "approveItem", "Marc approves");
      key = dueKey(f.flowId);
      expect([committed.filter((c) => c.subjectId === "zzc_standin0003").length, log("approvals.after_commit_due", f.flowId), log("approvals.after_commit_done", key)], "due (its row names the flow), not done").toEqual([0, 1, 0]);
      await holder.query(`SELECT pg_advisory_unlock(hashtextextended($1, 0))`, [afterCommitLockName(f.flowId)]);
    } finally {
      holder.release();
      await other.close();
    }
    await runJob();
    await runJob();
    expect([committed.filter((c) => c.subjectId === "zzc_standin0003").length, log("approvals.after_commit_done", key)]).toEqual([1, 1]);
  });

  it("SVC-APPROVALS-068 an onDecided that fails keeps the after-commit step: it is due with the decision and runs once", async () => {
    const { flowId } = await areaPort("approvals").submit({ session: memberSession(camille), subjectType: "zz_both", subjectId: "zzb_both000001", entityId: SEED.aurore, amount: { cents: 70000, currency: "EUR" } });
    const taskId = rig.sql(`SELECT id FROM approval_task WHERE flow_id = ${lit(flowId)}`)[0]![0]!;
    done(await approveItem(rig, marc, flowId, taskId), "approveItem", "Marc approves while the subject's own write fails");
    expect(rig.sql(`SELECT count(*) FROM event_log WHERE action = 'approvals.subject_not_told' AND record_id = 'zzb_both000001'`), "the subject was not told").toEqual([["1"]]);
    await runJob();
    expect(bothCommitted, "its after-commit step still ran, once").toEqual(["zzb_both000001"]);
  });

  it("SVC-APPROVALS-069 a step that always fails is tried at most 10 times, then left once with a given-up row", async () => {
    const { flowId } = await areaPort("approvals").submit({ session: memberSession(camille), subjectType: "zz_down", subjectId: "zzd_down000001", entityId: SEED.aurore, amount: { cents: 70000, currency: "EUR" } });
    const taskId = rig.sql(`SELECT id FROM approval_task WHERE flow_id = ${lit(flowId)}`)[0]![0]!;
    done(await approveItem(rig, marc, flowId, taskId), "approveItem", "Marc approves while the bank is down");
    for (let i = 0; i < 12; i += 1) await runJob();
    const key = dueKey(flowId);
    expect([downAttempts, log("approvals.after_commit_failed", key), log("approvals.after_commit_given_up", key)]).toEqual([10, 10, 1]);
    expect(rig.sql(`SELECT state FROM approval_flow WHERE id = ${lit(flowId)}`), "the approval stands").toEqual([["approved"]]);
  });

  it("SVC-APPROVALS-110 a flow's end emits one developer notice through the webhooks port, after the commit, ids only (approval.approved, approval.rejected)", async () => {
    const emitted: Array<{ organisationId: string; entityId: string | null; type: string; object: Record<string, string>; eventLogId: string | null }> = [];
    const release = registerAreaPort("webhooks", { emit: async (input) => void emitted.push(input) }, { standIn: true });
    try {
      const a = await open("zz_release", "zzr_webhook0001");
      done(await approveItem(rig, marc, a.flowId, a.taskId), "approveItem", "Marc approves");
      const b = await open("zz_release", "zzr_webhook0002");
      done(await call(rig, marc, "rejectItem", { params: { flowId: b.flowId }, body: { taskId: b.taskId, reason: "Wrong account" } }), "rejectItem", "Marc rejects");
      await runJob();
      expect(emitted.map((e) => ({ type: e.type, object: e.object, entityId: e.entityId, logged: typeof e.eventLogId === "string" }))).toEqual([
        { type: "approval.approved", object: { flowId: a.flowId, subjectType: "zz_release", subjectId: "zzr_webhook0001" }, entityId: SEED.aurore, logged: true },
        { type: "approval.rejected", object: { flowId: b.flowId, subjectType: "zz_release", subjectId: "zzr_webhook0002" }, entityId: SEED.aurore, logged: true },
      ]);
    } finally {
      release();
    }
  });

  it("SVC-APPROVALS-111 a developer notice that fails never reruns the subject's step: the step runs once; the notice is tried on its own, at most 10 times", async () => {
    let emits = 0;
    const release = registerAreaPort("webhooks", {
      emit: async () => {
        emits += 1;
        throw new Error("unknown event type approval.approved");
      },
    }, { standIn: true });
    try {
      const f = await open("zz_commit", "zzc_noticefail1");
      done(await approveItem(rig, marc, f.flowId, f.taskId), "approveItem", "Marc approves while the notice fails");
      for (let i = 0; i < 12; i += 1) await runJob();
      const key = dueKey(f.flowId);
      expect(
        [committed.filter((c) => c.subjectId === "zzc_noticefail1").length, log("approvals.after_commit_done", key), log("approvals.after_commit_failed", key)],
        "the subject's step ran once, to success, and never failed",
      ).toEqual([1, 1, 0]);
      expect(emits, "the notice is tried 10 times").toBe(10);
      const notice = rig.sql(`SELECT id FROM event_log WHERE action = 'approvals.notice_due' AND record_id = ${lit(f.flowId)}`).map((r) => r[0]!);
      expect(notice.length, "the notice has its own due row").toBe(1);
      expect([log("approvals.notice_failed", notice[0]!), log("approvals.notice_given_up", notice[0]!), log("approvals.notice_done", notice[0]!)]).toEqual([10, 1, 0]);
      expect(rig.sql(`SELECT state FROM approval_flow WHERE id = ${lit(f.flowId)}`), "the approval stands").toEqual([["approved"]]);
    } finally {
      release();
    }
  });

  it("SVC-APPROVALS-113 five after-commit steps started together on a pool of five: no step holds a pool connection while its onCommitted runs, so each step's own query gets one", async () => {
    const N = 5;
    // the runner's pool: five connections; an acquire waits at most 4 s (a held connection makes the step fail, never hang)
    const small = new pg.Pool({ connectionString: rig.env.TRAMP_DATABASE_URL, max: N, connectionTimeoutMillis: 4000 });
    const smallDb = { pool: small, orm: undefined, close: async () => undefined } as unknown as CoreDatabase;
    let started = 0;
    const finished: string[] = [];
    let allIn!: () => void;
    const together = new Promise<void>((resolve) => (allIn = resolve));
    const pooled: ApprovalSubjectWithCommit = {
      onDecided: async () => undefined,
      onCommitted: async (d) => {
        started += 1;
        if (started === N) allIn();
        await Promise.race([together, new Promise((resolve) => setTimeout(resolve, 3000))]); // the five run at once
        await small.query("SELECT 1"); // the step's own write, as svc-bills-pay's release records its order
        finished.push(d.subjectId);
      },
    };
    const unregisterPooled = registerApprovalSubject("zz_pool", pooled);
    const holder = openDatabase(rig.env, () => undefined)!;
    const held = await holder.pool.connect();
    const ids = Array.from({ length: N }, (_, i) => `zzo_pool00000${i + 1}`);
    try {
      const flows = [];
      for (const id of ids) flows.push(await open("zz_pool", id));
      // each step is left due (its flow's lock held while Marc approves), then run by five runners at once
      for (const f of flows) await held.query(`SELECT pg_advisory_lock(hashtextextended($1, 0))`, [afterCommitLockName(f.flowId)]);
      for (const f of flows) done(await approveItem(rig, marc, f.flowId, f.taskId), "approveItem", "Marc approves");
      for (const f of flows) await held.query(`SELECT pg_advisory_unlock(hashtextextended($1, 0))`, [afterCommitLockName(f.flowId)]);
      await Promise.all(ids.map((id) => afterCommit(smallDb, "2026-11-17T09:00:00.000Z", id)));
      expect(started, "the five steps started").toBe(N);
      expect([...finished].sort(), "each step's own query got a connection").toEqual(ids);
    } finally {
      held.release();
      await holder.close();
      unregisterPooled();
      await small.end();
    }
  }, 60_000);

  /** A flow of `subjectType` whose step is left due: its flow's lock is held while Marc approves (no runner may claim it). */
  async function dueFlow(subjectType: string, subjectId: string): Promise<{ flowId: string; key: string }> {
    const f = await open(subjectType, subjectId);
    const holder = openDatabase(rig.env, () => undefined)!;
    const held = await holder.pool.connect();
    try {
      await held.query(`SELECT pg_advisory_lock(hashtextextended($1, 0))`, [afterCommitLockName(f.flowId)]);
      done(await approveItem(rig, marc, f.flowId, f.taskId), "approveItem", "Marc approves");
      await held.query(`SELECT pg_advisory_unlock(hashtextextended($1, 0))`, [afterCommitLockName(f.flowId)]);
    } finally {
      held.release();
      await holder.close();
    }
    return { flowId: f.flowId, key: dueKey(f.flowId) };
  }

  it("SVC-APPROVALS-114 two runners on one due step: while the first runs it, the second finds its live claim and runs nothing", async () => {
    let calls = 0;
    let letGo!: () => void;
    const gate = new Promise<void>((resolve) => (letGo = resolve));
    const twice: ApprovalSubjectWithCommit = {
      onDecided: async () => undefined,
      onCommitted: async () => {
        calls += 1;
        if (calls === 1) await Promise.race([gate, new Promise((resolve) => setTimeout(resolve, 10_000))]); // the first run waits in the step
      },
    };
    const unregisterTwice = registerApprovalSubject("zz_twice", twice);
    const runner = openDatabase(rig.env, () => undefined)!;
    try {
      const { key } = await dueFlow("zz_twice", "zzt_twice000001");
      const first = runDueSteps(runner, "2026-11-17T09:00:00.000Z", "zzt_twice000001");
      for (let waited = 0; calls === 0 && waited < 5000; waited += 20) await new Promise((resolve) => setTimeout(resolve, 20));
      expect(calls, "the first runner is in the step").toBe(1);
      await runDueSteps(runner, "2026-11-17T09:00:00.000Z", "zzt_twice000001"); // the second runner, while the first still runs
      letGo();
      await first;
      expect([calls, log("approvals.after_commit_running", key), log("approvals.after_commit_done", key)], "one run, one claim, one done row").toEqual([1, 1, 1]);
    } finally {
      letGo();
      unregisterTwice();
      await runner.close();
    }
  });

  it("SVC-APPROVALS-115 a claim a stopped runner left is taken again once older than AFTER_COMMIT_LEASE_MINUTES; a younger one stops the runner", async () => {
    const ran: string[] = [];
    const unregisterLease = registerApprovalSubject("zz_lease", { onDecided: async () => undefined, onCommitted: async (d: CommittedDecision) => void ran.push(d.subjectId) } as ApprovalSubjectWithCommit);
    const runner = openDatabase(rig.env, () => undefined)!;
    try {
      const old = await dueFlow("zz_lease", "zzl_old00000001");
      const young = await dueFlow("zz_lease", "zzl_young000001");
      const now = new Date("2026-11-17T12:00:00.000Z");
      const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
      // two runners that claimed and stopped: no done or failed row names their claim
      rig.sql(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES
        ('evt_zzleaseold01', ${lit(SEED.org)}, NULL, 'approvals.after_commit_running', ${q(old.key)}, '${ago(AFTER_COMMIT_LEASE_MINUTES + 1)}', '{}'),
        ('evt_zzleaseyng01', ${lit(SEED.org)}, NULL, 'approvals.after_commit_running', ${q(young.key)}, '${ago(1)}', '{}')`);
      await runDueSteps(runner, now.toISOString(), "zzl_old00000001");
      await runDueSteps(runner, now.toISOString(), "zzl_young000001");
      expect(ran, "the stopped claim is taken again; the live one is left to its runner").toEqual(["zzl_old00000001"]);
      expect([log("approvals.after_commit_done", old.key), log("approvals.after_commit_done", young.key)]).toEqual([1, 0]);
    } finally {
      unregisterLease();
      await runner.close();
    }
  });

  it("SVC-APPROVALS-112 a bill under an Aurore bill policy (the engine, not version 1's chain) moves at its flow's end: approved to to_pay, rejected to rejected, changes asked to to_check", async () => {
    // last in this file: from here on, Aurore's new bills fall under this policy (rule 9)
    await publishTree(rig, marc, "bill", [needs("marc-only", [marc.personId])]);
    const ids = { a: await addBill(rig, camille, SEED.aurore, "s112-a"), r: await addBill(rig, camille, SEED.aurore, "s112-r"), c: await addBill(rig, camille, SEED.aurore, "s112-c") };
    const t = { a: await taskOf(rig, marc, ids.a), r: await taskOf(rig, marc, ids.r), c: await taskOf(rig, marc, ids.c) };
    expect(rig.sql(`SELECT DISTINCT node_id FROM approval_task WHERE flow_id IN (${lit(t.a.flowId)}, ${lit(t.r.flowId)}, ${lit(t.c.flowId)})`), "the engine's node, not version 1's chain").toEqual([["marc-only"]]);
    done(await approveItem(rig, marc, t.a.flowId, t.a.taskId), "approveItem", "Marc approves");
    done(await call(rig, marc, "rejectItem", { params: { flowId: t.r.flowId }, body: { taskId: t.r.taskId, reason: "Not our order" } }), "rejectItem", "Marc rejects");
    done(await call(rig, marc, "askChanges", { params: { flowId: t.c.flowId }, body: { taskId: t.c.taskId, reason: "Wrong VAT number" } }), "askChanges", "Marc asks for changes");
    const stage = async (billId: string) => (await getBill(rig, camille, billId)).stage;
    expect([await stage(ids.a), await stage(ids.r), await stage(ids.c)]).toEqual(["to_pay", "rejected", "to_check"]);
  });
});
