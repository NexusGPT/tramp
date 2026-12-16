/**
 * svc-approvals, the P1 rows of docs/spec/approvals.md section 3 that a BILL shows (APR-03, 33, 34, 36, 46, 47, 48,
 * 54), on the real service over the demo seed (world.ts). Each test is named by its row id and asserts that row's
 * "Check that can fail" cell; 009 and 010 check version 1's approve through the engine. Ids SVC-APPROVALS-001 to 019.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Rig } from "../../high-risk/rig.js";
import {
  addBill, approveItem, approveV1, call, count, done, flowOf, flowTasks, freshEmail, getBill, idsOf, lit, objects, person, refused, SEED, signInCamille, signInMarc, taskOf, type SignedIn,
} from "../../high-risk/v2/payables/kit.js";
import { billFixture, startWorld, stopWorld, submitPayBack } from "./world.js";

const FIXTURES = {
  "b3-50000": billFixture("APR-B3-500", 50000),
  "b3-49999": billFixture("APR-B3-499", 49999),
  "b33-1633": billFixture("APR-B33", 163346),
  "b34-70000": billFixture("APR-B34", 70000),
  "b36-70000": billFixture("APR-B36", 70000),
  "b48-12000": billFixture("APR-B48", 12000),
  "b9-12000": billFixture("APR-B9", 12000),
  "b10-70000": billFixture("APR-B10", 70000),
  "b11-70000": billFixture("APR-B11", 70000),
};
/** The version 2 Pay route (createPaymentRun) is svc-bills-pay's; its route file is not on this branch yet. */
const PAY_V2 = existsSync(fileURLToPath(new URL("../../../src/routes/v2-bills-pay.ts", import.meta.url)));
let rig: Rig;
let camille: SignedIn;
let marc: SignedIn;
let paul: SignedIn;
let ines: SignedIn;
const flowAnswer = (who: SignedIn, flowId: string) => call(rig, who, "getApprovalFlow", { params: { flowId } });
const panelOf = (body: unknown) => (body as { panel: { steps: Array<Record<string, unknown>>; [k: string]: unknown } }).panel;

describe("svc-approvals P1 rows on bills", () => {
  beforeAll(async () => {
    rig = await startWorld("aprbills", FIXTURES);
    camille = await signInCamille(rig);
    marc = await signInMarc(rig);
    paul = await person(rig, marc, "Paul Renard", "member", [SEED.aurore]);
    ines = await person(rig, marc, "Ines Lambert", "member", [SEED.aurore]);
  }, 300_000);
  afterAll(async () => stopWorld(rig));

  it("SVC-APPROVALS-001 APR-03 the default bill policy is version 1's rule: €500.00 shows 2 steps, €499.99 shows 1", async () => {
    const big = await addBill(rig, camille, SEED.aurore, "b3-50000");
    const small = await addBill(rig, camille, SEED.aurore, "b3-49999");
    const steps = async (billId: string) => (await flowTasks(rig, marc, await flowOf(rig, marc, billId))).tasks.length;
    expect([await steps(big), await steps(small)]).toEqual([2, 1]);
  });

  it("SVC-APPROVALS-002 APR-33 Camille approving the bill she added answers not_allowed, and no approval is written", async () => {
    const billId = await addBill(rig, camille, SEED.aurore, "b33-1633");
    const flowId = await flowOf(rig, marc, billId);
    const { tasks } = await flowTasks(rig, marc, flowId);
    refused(await approveItem(rig, camille, flowId, tasks[0]!), "not_allowed", "Camille approves her own bill");
    expect(count(rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(billId)}`)).toBe(0);
    const mine = await call(rig, camille, "listApprovals", { query: { view: "mine" } });
    done(mine, "listApprovals", "Camille's list answers (a 500 would hide the bill too)");
    expect(mine.text, "her own bill is not in her list").not.toContain(billId);
  });

  it("SVC-APPROVALS-003 APR-34 in a one-person organisation the person approves their own €700 bill and it moves to to_pay", async () => {
    const solo = await rig.signUp({ email: freshEmail("apr34-solo"), personName: "Noa Solo", organisationName: "Solo Atelier", firstEntityName: "Solo Atelier" });
    const billId = await addBill(rig, solo, solo.me.entitiesInScope[0]!.id, "b34-70000");
    const t = await taskOf(rig, solo, billId);
    // A supplier new to this organisation: its first bill carries version 1's warnings, and the approve shows them.
    done(await approveItem(rig, solo, t.flowId, t.taskId, (await getBill(rig, solo, billId)).warnings), "approveItem", "Noa approves alone");
    expect((await getBill(rig, solo, billId)).stage).toBe("to_pay");
    expect((await flowAnswer(solo, t.flowId)).text).toContain("You approve alone");
  });

  it("SVC-APPROVALS-004 APR-36 after the bank account changes, step 1 waits again and the earlier approval shows reset", async () => {
    const billId = await addBill(rig, camille, SEED.aurore, "b36-70000");
    const t = await taskOf(rig, paul, billId);
    done(await approveItem(rig, paul, t.flowId, t.taskId), "approveItem", "Paul gives step 1");
    done(await call(rig, marc, "correctBill", { params: { billId }, body: { iban: "BE44 0000 0000 1199" } }), "correctBill", "new IBAN");
    const after = await flowAnswer(marc, t.flowId);
    done(after, "getApprovalFlow", "read the flow");
    const body = after.body as { flow: { round: number }; tasks: Array<{ state: string }>; approvals: Array<{ personId: string; state: string }> };
    expect([body.flow.round, body.tasks[0]?.state]).toEqual([2, "waiting"]);
    expect(body.approvals.filter((a) => a.personId === paul.personId).map((a) => a.state)).toEqual(["reset"]);
  });

  it("SVC-APPROVALS-005 APR-47 Camille's list holds Delvaux with its warning; the approve with that warning gives step 1", async () => {
    const t = await taskOf(rig, camille, SEED.bill.delvaux);
    const row = objects((await call(rig, camille, "listApprovals", { query: { view: "mine" } })).body, (o) => o.subjectId === SEED.bill.delvaux)[0];
    expect(row?.warnings).toEqual(["new_bank_account"]);
    refused(await approveItem(rig, camille, t.flowId, t.taskId, []), "conflict", "the approve without the warning on screen");
    done(await approveItem(rig, camille, t.flowId, t.taskId, ["new_bank_account"]), "approveItem", "approve with the warning");
    const panel = panelOf((await flowAnswer(camille, t.flowId)).body);
    expect(panel.steps[0]?.status).toBe("approved");
  });

  it("SVC-APPROVALS-006 APR-46 Marc sees the Delvaux bill at step 2 and Ines's pay-back at step 1 in one list", async () => {
    const { payBackId } = await submitPayBack(rig, ines, 31240);
    const mine = await call(rig, marc, "listApprovals", { query: { view: "mine" } });
    done(mine, "listApprovals", "Marc's list");
    const stepOf = (id: string) => objects(mine.body, (o) => o.subjectId === id).map((o) => o.step);
    expect([stepOf(SEED.bill.delvaux), stepOf(payBackId)]).toEqual([[2], [1]]);
  });

  it("SVC-APPROVALS-007 APR-48 a reject without a reason answers invalid naming reason; with one it rejects", async () => {
    const billId = await addBill(rig, camille, SEED.aurore, "b48-12000");
    const t = await taskOf(rig, marc, billId);
    const bare = await call(rig, marc, "rejectItem", { params: { flowId: t.flowId }, body: { taskId: t.taskId } });
    refused(bare, "invalid", "reject without a reason");
    expect(bare.text).toContain("reason");
    done(await call(rig, marc, "rejectItem", { params: { flowId: t.flowId }, body: { taskId: t.taskId, reason: "Not our order" } }), "rejectItem", "reject with a reason");
    expect((await getBill(rig, camille, billId)).stage).toBe("rejected");
  });

  it("SVC-APPROVALS-008 APR-54 the pay-back and the bill show the same panel, in the same words", async () => {
    const { flowId: pbFlow } = await submitPayBack(rig, ines, 4200);
    const billFlow = await flowOf(rig, marc, await addBill(rig, camille, SEED.aurore, "b3-49999"));
    const a = panelOf((await flowAnswer(marc, billFlow)).body);
    const b = panelOf((await flowAnswer(marc, pbFlow)).body);
    expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
    expect(Object.keys(a.steps[0]!).sort()).toEqual(Object.keys(b.steps[0]!).sort());
    const waiting = (p: typeof a) => String(p.steps.find((s) => s.status === "waiting")?.line);
    expect(waiting(a)).toMatch(/^Waiting on /);
    expect(waiting(b)).toMatch(/^Waiting on /);
    expect(idsOf(b, "approval_flow")).toEqual([]);
  });

  it("SVC-APPROVALS-009 version 1's approve goes through the flow: its row names the flow, the task and the round, and the flow ends approved", async () => {
    const billId = await addBill(rig, camille, SEED.aurore, "b9-12000");
    done(await approveV1(rig, marc, billId), "approveBill", "Marc approves on the version 1 route");
    expect(rig.sql(`SELECT flow_id IS NOT NULL, task_id IS NOT NULL, round FROM approval WHERE bill_id = ${lit(billId)}`)).toEqual([["t", "t", "1"]]);
    const flowId = rig.sql(`SELECT flow_id FROM approval WHERE bill_id = ${lit(billId)}`)[0]![0]!; // a decided flow leaves the waiting views
    const body = (await flowAnswer(marc, flowId)).body as { flow: { state: string }; tasks: Array<{ state: string }> };
    expect([body.flow.state, body.tasks.map((t) => t.state)]).toEqual(["approved", ["approved"]]);
  });

  it("SVC-APPROVALS-010 a bill blocked from step 1 by its only finance lead: version 1's approve keeps version 1's chain, version 2's opens step 1 (rules 2 and 6)", async () => {
    const billId = await addBill(rig, marc, SEED.aurore, "b10-70000");
    refused(await approveV1(rig, camille, billId), "not_allowed", "version 1 route: blocked from step 1 (HR-06)");
    const t = await taskOf(rig, camille, billId);
    done(await approveItem(rig, camille, t.flowId, t.taskId), "approveItem", "version 2 route: Camille gives step 1");
    expect((await getBill(rig, camille, billId)).stage).toBe("to_approve");
    expect((await flowAnswer(marc, t.flowId)).text).toContain("needs a second finance lead");
  });

  it.runIf(PAY_V2)(`SVC-APPROVALS-011 Pay on the version 2 route (a payment run) is refused at step 1 of 2 and pays nothing${PAY_V2 ? "" : " (waits for server/src/routes/v2-bills-pay.ts)"}`, async () => {
    const billId = await addBill(rig, camille, SEED.aurore, "b11-70000");
    const t = await taskOf(rig, paul, billId);
    done(await approveItem(rig, paul, t.flowId, t.taskId), "approveItem", "Paul gives step 1 of 2");
    const run = await call(rig, marc, "createPaymentRun", { body: { name: "SVC-011 run", billIds: [billId] } });
    refused(run, "not_allowed", "Pay at step 1 of 2 (version 1's rule: paid only once every approval is given)");
    expect(rig.sql(`SELECT count(*) FROM payment_order WHERE bill_id = ${lit(billId)}`)).toEqual([["0"]]);
  });
});
