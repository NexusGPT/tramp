import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectRefused, expectStatus, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS } from "../../high-risk/rig.js";
import { AURORE, CAMILLE, DB, DELVAUX, expectNewestFirst, insertEvent, MARC, startActivityRig } from "./activity-rig.js";
import type { ActivityRig } from "./activity-rig.js";

/**
 * SEC-22 (security-roles.md section 3): "Admin opens Activity · Lists every logged event, newest first · Marc sees
 * 'Camille approved bill Delvaux' with time and entity", and R1 on the log: another organisation's rows never show.
 * High-risk (a person's data). Own rig and own rows: this file runs alone or with the others, in any order.
 */
const T = { timeout: TEST_TIMEOUT_MS };
let a: ActivityRig;
beforeAll(async () => {
  if (!DB) return;
  a = await startActivityRig("sec22list", ["marc", "camille", "sofia", "accountant"]);
}, RIG_TIMEOUT_MS);
afterAll(async () => void (await a?.rig.close()), RIG_TIMEOUT_MS);

describe.skipIf(!DB)("SEC-22 Activity lists the organisation's events", () => {
  it("SEC-22 Marc opens Activity and sees 'Camille approved bill Delvaux' with time and entity, newest first", T, async () => {
    expectStatus(await a.call("camille", "POST", `/v1/bills/${DELVAUX}/approve`, { warningsShown: ["new_bank_account"] }), 200, "Camille approves step 1");
    expectStatus(await a.call("marc", "POST", `/v1/bills/${DELVAUX}/approve`, { warningsShown: ["new_bank_account"] }), 200, "Marc approves step 2");
    const p = await a.page("marc");
    // The service clock keeps whole seconds, so two approvals in one second tie on time; the id then orders them.
    // Other areas file their own rows around an approval (the approvals engine's after-commit job): read this test's kind.
    const approvals = p.events.filter((e) => e.action === "approveBill");
    expect(approvals.slice(0, 2).map((e) => `${e.action} ${e.actor.id}`).sort(), "the two approvals are the newest approveBill rows").toEqual([`approveBill ${CAMILLE}`, `approveBill ${MARC}`]);
    const camille = p.events.find((e) => e.actor.id === CAMILLE);
    expect(camille).toMatchObject({ action: "approveBill", actor: { type: "person", id: CAMILLE }, record: { id: DELVAUX, type: "bill" }, entity: { id: AURORE } });
    expect(camille?.text).toMatch(/^Camille\b.* approved bill Delvaux/);
    expect(camille?.entity?.name).toMatch(/Aurore/);
    expect(camille?.at, "the time of the approval, on the demo day").toMatch(/^2026-11-17T/);
    expectNewestFirst(p.events);
    const one = await a.call("marc", "GET", `/v1/activity/${camille?.id ?? ""}`);
    expectStatus(one, 200, "getActivityEvent");
    expect(one.body).toMatchObject({ id: camille?.id, kind: "bill.approve_bill", entity: { id: AURORE } });
    expect((await a.page("accountant")).events.map((e) => e.id), "the accountant reads the same log").toContain(camille?.id);
  });

  it("SEC-22 without read_activity a member gets not_allowed, never the data", T, async () => {
    for (const who of ["camille", "sofia"]) {
      expectRefused(await a.call(who, "GET", "/v1/activity"), ["not_allowed"], `${who} (member) opens Activity`);
      expectRefused(await a.call(who, "GET", "/v1/activity/kinds"), ["not_allowed"], `${who} (member) opens the kinds`);
    }
  });

  it("SEC-22 a member asking one event by id gets not_allowed, and none of its before, after or detail", T, async () => {
    insertEvent(a.rig, {
      id: "evt_memberask01", personId: MARC, action: "correctBill", recordId: DELVAUX, at: "2026-11-12T09:15:00+01:00",
      detail: { before: { note: "BEFORE-7731" }, after: { note: "AFTER-7731" }, note: "DETAIL-7731" },
    });
    const camille = await a.call("camille", "GET", "/v1/activity/evt_memberask01");
    expectRefused(camille, ["not_allowed"], "Camille (member, Aurore) asks for an Aurore event");
    expect(camille.text.includes("7731"), "the refusal carries none of the event's values").toBe(false);
    const sofia = await a.call("sofia", "GET", "/v1/activity/evt_memberask01");
    expectRefused(sofia, ["not_found"], "Sofia (member, Lumen) asks for the Aurore event: out of scope first");
    expect(sofia.text.includes("7731")).toBe(false);
    expectStatus(await a.call("marc", "GET", "/v1/activity/evt_memberask01"), 200, "Marc reads it");
  });

  it("SEC-22 another organisation's events never show: not in the list, and one asked by id answers like a missing one", T, async () => {
    insertEvent(a.rig, { id: "evt_ownorg00001", personId: MARC, action: "correctBill", recordId: DELVAUX, at: "2026-11-12T09:00:00+01:00" });
    const other = await a.rig.signUp({ email: `other-${process.pid}-${Date.now().toString(36)}@tramp-hr.example`, personName: "Olga Other", organisationName: "Other Org", firstEntityName: "Other Co" });
    const theirs = a.rig.sql(`SELECT id FROM event_log WHERE organisation_id = '${other.me.organisation.id}'`).map((r) => r[0] ?? "");
    expect(theirs.length, "the other organisation's sign-up wrote events").toBeGreaterThan(0);
    expect((await a.page("marc", `?actor=${other.personId}`)).events, "Marc filters on the other organisation's person: nothing").toEqual([]);
    const seen: string[] = [];
    let cursor: string | null = "";
    for (let i = 0; i < 20 && cursor !== null; i++) {
      const page = await a.page("marc", `?pageSize=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      seen.push(...page.events.map((e) => e.id));
      cursor = page.nextCursor;
    }
    expect(seen, "Marc's log holds his own organisation's row").toContain("evt_ownorg00001");
    expect(seen.filter((id) => theirs.includes(id)), "no row of the other organisation in Marc's whole log").toEqual([]);
    const missing = await a.call("marc", "GET", "/v1/activity/evt_doesnotexist01");
    const across = await a.call("marc", "GET", `/v1/activity/${theirs[0] ?? ""}`);
    expect([missing.status, across.status, across.text], "another organisation's event answers exactly like a missing one").toEqual([404, 404, missing.text]);
  });
});
