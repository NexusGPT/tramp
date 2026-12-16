/**
 * svc-approvals, a foreign bill's approval (docs/CORE-SEAMS-V2.md "A foreign bill on version 1 screens" and "A foreign
 * bill with no exchange rate at approval"), on the real service over the demo seed (world.ts): the threshold and every
 * amount condition read the euro value at the ECB rate of the bill's date (the seed's USD rate of 3 Nov, 1.0792 per
 * euro, for a bill dated 5 Nov); with no rate (a bill dated 20 Oct: no USD rate in the 7 days before) the bill takes
 * two steps and says why, and its amount is never compared as euros. And the bill sync sends one query at a time on
 * its transaction's client (pg 8 warns on overlapping queries, svc-bills-pay's log), as do the approve paths and the
 * removal check. Ids SVC-APPROVALS-130 to 139.
 */
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadSession, openDatabase, type CoreDatabase } from "../../../src/core/index.js";
import { syncBills } from "../../../src/areas/approvals/usecases/common.js";
import { decideIn } from "../../../src/areas/approvals/usecases/decide.js";
import { removalBlockers } from "../../../src/areas/approvals/usecases/removal.js";
import { decideBill } from "../../../src/areas/approvals/bill/decide.js";
import type { Rig } from "../../high-risk/rig.js";
import { addBill, approveItem, call, done, flowOf, getBill, lit, person, SEED, signInCamille, signInMarc, taskOf, type SignedIn } from "../../high-risk/v2/payables/kit.js";
import { billFixture, needs, publishTree, startWorld, stopWorld } from "./world.js";

const USD_PER_EURO = 1.0792; // the seed's USD rate of 3 Nov 2026 (seed/data/v2/money.ts)
const FIXTURES = {
  "fx-1200": billFixture("APR-FX-1200", 12000),
  "fx-520": billFixture("APR-FX-520", 12000),
  "fx-norate": billFixture("APR-FX-NORATE", 12000),
  "fx-sync": billFixture("APR-FX-SYNC", 12000),
  "fx-eng-520": billFixture("APR-FX-ENG520", 12000),
  "fx-eng-norate": billFixture("APR-FX-ENGNR", 12000),
  "fx-list-520": billFixture("APR-FX-LIST520", 12000),
  "fx-rm-usd": billFixture("APR-FX-RMUSD", 12000),
  "fx-rm-eur": billFixture("APR-FX-RMEUR", 52000),
  "fx-dec-eur": billFixture("APR-FX-DECEUR", 12000),
  "fx-dec-eng": billFixture("APR-FX-DECENG", 12000),
};
let rig: Rig;
let db: CoreDatabase;
let camille: SignedIn;
let marc: SignedIn;
let paul: SignedIn;

/** A bill Camille adds and submits, then made a USD bill of `issuedOn` before any version 2 read adopts it. */
async function usdBill(key: keyof typeof FIXTURES, cents: number, issuedOn: string): Promise<string> {
  const billId = await addBill(rig, camille, SEED.aurore, key);
  expect(rig.sql(`SELECT count(*) FROM approval_flow WHERE subject_id = ${lit(billId)}`), "no flow yet: the version 2 read below adopts it").toEqual([["0"]]);
  rig.sql(`UPDATE bill SET total_currency = 'USD', total_cents = ${cents}, issued_on = '${issuedOn}' WHERE id = ${lit(billId)}`);
  return billId;
}
/** The bill's flow as Marc reads it (any view: step 1 of a two-step bill is not his while he is its only finance lead). */
const flowOfBill = async (billId: string) => {
  const flowId = await flowOf(rig, marc, billId);
  const answer = await call(rig, marc, "getApprovalFlow", { params: { flowId } });
  done(answer, "getApprovalFlow", `the flow of ${billId}`);
  const body = answer.body as { flow: { amount: { cents: number; currency: string } | null }; tasks: Array<{ id: string; nodeId: string }>; panel: { modeText: string | null } };
  return { flowId, taskId: body.tasks[0]?.id ?? "none", body };
};
const euroCents = (usdCents: number) => Math.round(usdCents / USD_PER_EURO);
const NOW = "2026-11-17T09:00:00.000Z";

/**
 * A transaction on one pool client, handed to `fn` behind a proxy that counts the queries in flight on it, then rolled
 * back. Answers the most queries that were in flight at once (pg 8 warns on more than one, pg 9 refuses them).
 */
async function mostInFlight(fn: (client: pg.PoolClient) => Promise<unknown>): Promise<number> {
  const client = await db.pool.connect();
  let inFlight = 0;
  let most = 0;
  const counting = new Proxy(client, {
    get(target, prop) {
      if (prop === "query") {
        return async (...args: unknown[]) => {
          inFlight += 1;
          most = Math.max(most, inFlight);
          try {
            return await (target.query as (...a: unknown[]) => Promise<unknown>).apply(target, args);
          } finally {
            inFlight -= 1;
          }
        };
      }
      const v = Reflect.get(target, prop, target) as unknown;
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  }) as pg.PoolClient;
  try {
    await client.query("BEGIN");
    await fn(counting);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
  return most;
}
const marcSession = async () => (await loadSession(db, marc.personId))!.session;

describe("svc-approvals a foreign bill's approval", () => {
  beforeAll(async () => {
    rig = await startWorld("aprfx", FIXTURES);
    db = openDatabase(rig.env, () => undefined)!;
    camille = await signInCamille(rig);
    marc = await signInMarc(rig);
    paul = await person(rig, marc, "Paul Renard", "member", [SEED.aurore]);
  }, 300_000);
  afterAll(async () => {
    await db?.pool.end();
    await stopWorld(rig);
  });

  it("SVC-APPROVALS-130 a USD bill is compared at its euro value: $1,200 (€1,111.94) takes two steps, $520 (€481.84) one, and one approval pays it", async () => {
    const big = await flowOfBill(await usdBill("fx-1200", 120000, "2026-11-05"));
    const smallId = await usdBill("fx-520", 52000, "2026-11-05");
    const small = await flowOfBill(smallId);
    expect([big.body.tasks.length, small.body.tasks.length], "steps of $1,200 and $520 against the €500 threshold").toEqual([2, 1]);
    expect(small.body.flow.amount, "the flow's amount is the euro value").toEqual({ cents: euroCents(52000), currency: "EUR" });
    done(await approveItem(rig, marc, small.flowId, small.taskId), "approveItem", "Marc approves the $520 bill");
    expect((await getBill(rig, camille, smallId)).stage, "one approval: the bill moves to To pay").toBe("to_pay");
  });

  it("SVC-APPROVALS-131 a USD bill with no rate for its date takes two steps, says why, and keeps its own amount (never compared as euros)", async () => {
    const f = await flowOfBill(await usdBill("fx-norate", 30000, "2026-10-20"));
    expect(f.body.tasks.length, "$300 with no rate: two steps, never one on a guess").toBe(2);
    expect(f.body.flow.amount).toEqual({ cents: 30000, currency: "USD" });
    expect(f.body.panel.modeText ?? "", "the panel says why").toMatch(/no USD exchange rate/);
  });

  it("SVC-APPROVALS-132 the bill sync sends one query at a time on its transaction's client", async () => {
    const billId = await addBill(rig, camille, SEED.aurore, "fx-sync");
    const client = await db.pool.connect();
    let inFlight = 0;
    let most = 0;
    const counting = new Proxy(client, {
      get(target, prop) {
        if (prop === "query") {
          return async (...args: unknown[]) => {
            inFlight += 1;
            most = Math.max(most, inFlight);
            try {
              return await (target.query as (...a: unknown[]) => Promise<unknown>).apply(target, args);
            } finally {
              inFlight -= 1;
            }
          };
        }
        const v = Reflect.get(target, prop, target) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    }) as pg.PoolClient;
    try {
      const session = (await loadSession(db, marc.personId))!.session;
      await client.query("BEGIN");
      await syncBills(counting, session, "2026-11-17T09:00:00.000Z", [billId]);
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    expect(rig.sql(`SELECT count(*) FROM approval_flow WHERE subject_id = ${lit(billId)}`), "the sync adopted the bill").toEqual([["1"]]);
    expect(most, "the most queries in flight at once on the client").toBe(1);
  });

  it("SVC-APPROVALS-134 the approvals list reads a foreign bill at its euro value: the $520 bill takes one step, so it is Marc's to approve", async () => {
    // read as euros it would take two steps, and step 1 would not be Marc's while he is the only finance lead
    const billId = await usdBill("fx-list-520", 52000, "2026-11-05");
    const t = await taskOf(rig, marc, billId);
    const list = await call(rig, marc, "listApprovals", { query: { view: "mine" } });
    done(list, "listApprovals", "Marc's list");
    const row = (list.body as { items: Array<{ flowId: string; stepsTotal: number; amount: { cents: number; currency: string } | null }> }).items.find((r) => r.flowId === t.flowId);
    expect([row?.stepsTotal, row?.amount]).toEqual([1, { cents: euroCents(52000), currency: "EUR" }]);
  });

  it("SVC-APPROVALS-135 the removal check reads a foreign bill at its euro value: without Marc, the $520 bill (one step) still has Paul, while a €520 bill (two steps) has no finance lead for step 2", async () => {
    // neither bill is read through version 2 first, so the check reads version 1's chain: a two-step bill with no
    // finance lead left for step 2 waits from step 1 (domain/approval/chain.ts), a one-step bill needs none
    const usd = await usdBill("fx-rm-usd", 52000, "2026-11-05");
    const eur = await addBill(rig, camille, SEED.aurore, "fx-rm-eur");
    const blocked = (await removalBlockers(db.pool, { organisationId: SEED.org, personId: marc.personId })).subjectIds;
    expect(blocked, "control: the €520 bill is blocked without its only finance lead").toContain(eur);
    expect(blocked, "the $520 bill (€481.84, one step) is not").not.toContain(usd);
  });

  it("SVC-APPROVALS-136 one query at a time on a transaction's client: version 1's approve of a bill (bill/decide.ts) and the removal check on remove-person's client (usecases/removal.ts)", async () => {
    const billId = await addBill(rig, camille, SEED.aurore, "fx-dec-eur");
    await flowOf(rig, marc, billId);
    const session = await marcSession();
    const decided = await mostInFlight((c) => decideBill(c, session, billId, { verdict: "approved", warningsShown: [], reason: null, widen: true, flow: null }, NOW));
    const removal = await mostInFlight((c) => removalBlockers(c, { organisationId: SEED.org, personId: paul.personId }));
    expect({ decided, removal }, "the most queries in flight at once on the client").toEqual({ decided: 1, removal: 1 });
  });

  it("SVC-APPROVALS-133 under an Aurore bill policy, an amount condition reads the euro value; with no rate the amount-gated step applies", async () => {
    // last in this file: from here on, Aurore's new bills fall under this policy (rule 9)
    await publishTree(rig, marc, "bill", [needs("everyone", [marc.personId]), needs("big", [paul.personId], { condition: { field: "amount", operator: "between", value: [50000, null] } })]);
    const priced = await flowOfBill(await usdBill("fx-eng-520", 52000, "2026-11-05"));
    const noRate = await flowOfBill(await usdBill("fx-eng-norate", 30000, "2026-10-20"));
    expect(priced.body.tasks.map((t) => t.nodeId), "$520 is €481.84: the €500 step does not apply").toEqual(["everyone"]);
    expect(noRate.body.tasks.map((t) => t.nodeId), "$300 with no rate: never compared as euros, the step applies").toEqual(["everyone", "big"]);
  });

  it("SVC-APPROVALS-137 one query at a time on a transaction's client: the approve of a bill under the Aurore bill policy (usecases/decide.ts, after SVC-133's policy)", async () => {
    const billId = await addBill(rig, camille, SEED.aurore, "fx-dec-eng");
    const flowId = await flowOf(rig, marc, billId);
    expect(rig.sql(`SELECT node_id FROM approval_task WHERE flow_id = ${lit(flowId)}`), "the engine's node").toEqual([["everyone"]]);
    const session = await marcSession();
    const most = await mostInFlight((c) => decideIn(c, session, { now: NOW, today: NOW.slice(0, 10) }, flowId, "approved", { taskId: null, warningsShown: [], reason: null, asException: false, widen: true }));
    expect(most, "the most queries in flight at once on the client").toBe(1);
  });
});
