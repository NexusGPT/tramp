/**
 * core-seams-v2: bill approval guards (CS-GUARD), approval subjects inside the decision's transaction (CS-SUBJECT),
 * the sign-in step (CS-SIGNIN). On a database at 0003 with the demo seed. Needs TRAMP_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase, withTransaction, type CoreDatabase } from "../../src/core/database.js";
import { newId } from "../../src/core/ids.js";
import { notifyApprovalDecided, registerApprovalSubject, registerBillApprovalGuard, registerSignInStep, signInStep } from "../../src/ports/index.js";
import type { SignInStep } from "../../src/ports/index.js";
import { MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, count, lit } from "../high-risk/rig.js";
import { startCoreRig, type CoreRig } from "./core-rig.js";

const T = { timeout: TEST_TIMEOUT_MS };
const DELVAUX = "bill_dt2026118"; // to_approve, two steps; Camille gives step 1 with new_bank_account shown
let c: CoreRig;
let db: CoreDatabase;
beforeAll(async () => {
  c = await startCoreRig("csapprove");
  const opened = openDatabase(c.rig.env, () => undefined);
  if (opened === null) throw new Error("no database: set TRAMP_DATABASE_URL");
  db = opened;
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await db?.close();
  await c?.close();
});
const approve = () => c.rig.call("POST", `/v1/bills/${DELVAUX}/approve`, { token: c.camille.token, body: { warningsShown: ["new_bank_account"] } });
const approvals = (billId: string) => count(c.rig, `SELECT count(*) FROM approval WHERE bill_id = ${lit(billId)} AND reset = false`);

describe("CS-GUARD approveBill asks EVERY bill approval guard, in order, before any write (HR-PUR-01)", () => {
  it("the second of two guards refuses: 403 with its text, both asked in order, nothing written; without it the approval goes through", T, async () => {
    const seen: string[] = [];
    // the guard reads through what it is handed: no approval row yet, and the bill's row lock (approveBill's FOR UPDATE) is its own
    const offFirst = registerBillApprovalGuard(async (i) => {
      const rows = (await i.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM approval WHERE bill_id = $1 AND reset = false`, [i.billId])).rows[0]?.n;
      const mine = await i.db.query(`SELECT 1 FROM bill WHERE id = $1 FOR UPDATE NOWAIT`, [i.billId]).then(() => "the lock is mine", () => "the lock is not mine");
      const other = await db.pool.query(`SELECT 1 FROM bill WHERE id = $1 FOR UPDATE NOWAIT`, [i.billId]).then(() => "free elsewhere", () => "locked elsewhere");
      seen.push(`first ${i.billId} ${i.organisationId} ${i.session.personId} rows=${rows} ${mine} ${other}`);
      return null;
    });
    const offSecond = registerBillApprovalGuard(async () => (seen.push("second"), { refuse: "this bill is over its purchase order by 120.00 EUR" }));
    const refused = await approve();
    offSecond();
    expect([refused.status, (refused.body as { error: unknown }).error]).toEqual([403, { code: "not_allowed", message: "this bill is over its purchase order by 120.00 EUR" }]);
    const first = `first ${DELVAUX} ${c.camille.organisationId} ${c.camille.personId} rows=0 the lock is mine locked elsewhere`;
    expect(seen, "asked inside the transaction, before the approval row").toEqual([first, "second"]);
    expect(approvals(DELVAUX), "no approval row").toBe(0);
    expect((await approve()).status).toBe(200);
    expect(seen.at(-1), "the approval that writes: still asked before its row").toBe(first);
    offFirst();
    expect(approvals(DELVAUX)).toBe(1);
    expect(c.rig.sql(`SELECT actor_type, actor_id, subject_id FROM event_log WHERE action = 'approveBill' AND record_id = ${lit(DELVAUX)}`)).toEqual([["person", c.camille.personId, DELVAUX]]);
  });
});

describe("CS-SUBJECT onDecided runs in the decision's transaction: a handler that throws rolls the decision back", () => {
  it("no approval row, the bill's stage and number unchanged, the error reaches the approvals part", T, async () => {
    // a bill still waiting for approval, so the decision's own write (stage to_pay) would show
    const [bill] = c.rig.sql(`SELECT id, entity_id, stage, number FROM bill WHERE id <> ${lit(DELVAUX)} AND stage = 'to_approve' ORDER BY id LIMIT 1`);
    const [billId, entityId, stage, number] = bill ?? [];
    if (billId === undefined) throw new Error("the demo seed has a second bill");
    const approvalsBefore = approvals(billId);
    const told: unknown[] = [];
    c.undo.push(registerApprovalSubject("bill_cs", {
      onDecided: async ({ subjectId, flowState, round, db: tx }) => {
        told.push({ subjectId, flowState, round });
        await tx.query(`UPDATE bill SET number = 'CS-CHANGED' WHERE id = $1`, [subjectId]);
        throw new Error("the bill part failed");
      },
    }));
    const decision = withTransaction(db, async (tx) => {
      await tx.query(`INSERT INTO approval (id, entity_id, bill_id, person_id, step, verdict, reason, warnings_shown, at, reset) VALUES ($1, $2, $3, $4, 1, 'approved', NULL, '{}'::text[], now(), false)`, [newId("approval"), entityId, billId, c.camille.personId]);
      await tx.query(`UPDATE bill SET stage = 'to_pay' WHERE id = $1`, [billId]);
      await notifyApprovalDecided({ subjectType: "bill_cs", subjectId: billId, flowState: "changes_requested", round: 2, db: tx });
    });
    await expect(decision).rejects.toThrow("the bill part failed");
    expect(told, "the subject, the state and the round as the approvals part gave them").toEqual([{ subjectId: billId, flowState: "changes_requested", round: 2 }]);
    expect([approvals(billId), c.rig.sql(`SELECT stage, number FROM bill WHERE id = ${lit(billId)}`)]).toEqual([approvalsBefore, [[stage, number]]]);
  });
});

describe("CS-SIGNIN openSession asks the registered sign-in step after the email code (SEC-16)", () => {
  it("a second step answers the step's methods and writes no session row; without the step the same person signs in", T, async () => {
    const sessions = () => count(c.rig, `SELECT count(*) FROM "session" s JOIN "user" u ON u.id = s."userId" WHERE lower(u.email) = '${MARC}'`); // a constant of the rig
    const before = sessions();
    const asked: string[] = [];
    // the sign-in area registers its own step when its route file loads: the test stands in for that step's decision
    const decide: SignInStep["decide"] = async ({ personId }) => (asked.push(personId), { kind: "second_step", pendingToken: "pst_cs_0123456789abcdef", methods: ["authenticator"] });
    const registered = signInStep();
    const kept = registered?.decide;
    const off = registered === undefined ? registerSignInStep({ decide }) : () => void (registered.decide = kept as SignInStep["decide"]);
    if (registered !== undefined) registered.decide = decide;
    expect((await c.rig.call("POST", "/v1/auth/code", { body: { email: MARC, purpose: "sign_in" } })).status).toBe(202);
    const code = (await c.rig.ports.sender.sent()).filter((s) => s.to === MARC).at(-1)?.code;
    const opened = await c.rig.call("POST", "/v1/auth/session", { body: { email: MARC, code } });
    off();
    // the sign-in part's answer of a second step (contracts AuthApi.SecondStepAsked): the step's methods and token, no session
    expect([opened.status, opened.body]).toEqual([200, { secondStep: ["authenticator"], pendingToken: "pst_cs_0123456789abcdef" }]);
    expect(sessions(), "no session row").toBe(before);
    expect((await c.rig.signIn(MARC)).personId).toBe(asked[0]);
  });
});
