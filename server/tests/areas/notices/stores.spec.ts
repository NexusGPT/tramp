/**
 * svc-notices, the parts the stores of 0003 and 0004 switched on: the organisation's channels off (NOTE-04), the
 * sender addresses (NOTE-18), the AI tool's confirmation (NOTE-38), and the kinds other parts send through the port
 * (budgets' spend-limit alert to a member, BUD-H12; the portal's supplier comment to the payer, BILL-76).
 * Ids SVC-NOTICES-060 to SVC-NOTICES-079.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearSink } from "../../../src/areas/notices/channels/email-sink.js";
import { areaPort, registerAreaPort } from "../../../src/ports/v2/index.js";
import { BILL, ENT, ORG, PERSON, SUBJECT, startNoticeWorld, type NoticeWorld , canRun } from "./fixture.js";

let w: NoticeWorld;
const decided: string[] = [];
let unregister: () => void = () => {};
const codeOf = async (to: string) => /code: ([A-Z2-9]{6})$/.exec((await w.ports.mail.sent()).filter((m) => m.to === to).at(-1)?.subject ?? "")?.[1] ?? "";

describe.skipIf(!canRun())("svc-notices stores on a throwaway Postgres", () => {
  beforeAll(async () => {
    w = await startNoticeWorld("notices_stores");
    unregister = registerAreaPort("approvals", {
      submit: async () => ({ flowId: "aflw_stand0001", state: "waiting" }),
      stateOf: async () => null,
      decide: async ({ session, subjectId, verdict }) => (decided.push(`${session.personId}:${subjectId}:${verdict}`), { flowId: "aflw_stand0001", state: "approved" }),
    }, { standIn: true }); // the merged approvals part registers the real port at load
  }, 180_000);
  afterAll(async () => {
    unregister();
    await w?.stop();
  });
  beforeEach(async () => {
    clearSink();
    decided.length = 0;
    await w.db.pool.query(`DELETE FROM notice_delivery; DELETE FROM notice; DELETE FROM notice_preference; DELETE FROM sender_address; DELETE FROM pending_confirmation; DELETE FROM sign_in_lockout WHERE email LIKE 'sender:%'; UPDATE organisation SET channels_off = '{}'`);
  });

  it("SVC-NOTICES-060 NOTE-04 with push off for the organisation, a notice files push as skipped_org_off and sends no push", async () => {
    expect((await w.call("marc", "PUT", "/v1/organisation/notice-settings", { channelsOff: ["push"] })).status).toBe(200);
    expect((await w.call("camille", "PUT", "/v1/organisation/notice-settings", { channelsOff: [] })).status, "a member is no admin").toBe(403);
    const before = (await w.ports.push.sent()).length;
    const r = await areaPort("notices").send({ organisationId: ORG, entityId: ENT.aurore, recipientPersonId: PERSON.camille, kind: "document_missing", subjectType: "movement", subjectId: "mv_notegarage1017", facts: {}, dedupeKey: "org-off:1" });
    const push = (await w.db.pool.query<{ state: string }>(`SELECT state FROM notice_delivery WHERE notice_id = $1 AND channel = 'push'`, [r.noticeId])).rows[0];
    expect(push?.state).toBe("skipped_org_off");
    expect((await w.ports.push.sent()).length).toBe(before);
  });

  it("SVC-NOTICES-061 NOTE-18 a sender address is verified by its six-character code; 5 wrong codes lock it", async () => {
    const add = await w.call("camille", "POST", "/v1/me/sender-addresses", { email: "Camille.Perso@Example.com" });
    expect(add.body).toMatchObject({ email: "camille.perso@example.com", state: "waiting_code" });
    const id = add.body["id"] as string;
    expect((await w.call("marc", "POST", "/v1/me/sender-addresses", { email: "camille.perso@example.com" })).status, "one address, one person").toBe(409);
    const code = await codeOf("camille.perso@example.com");
    expect((await w.call("marc", "POST", `/v1/me/sender-addresses/${id}/verify`, { code })).status, "another person's address").toBe(404);
    expect((await w.call("camille", "POST", `/v1/me/sender-addresses/${id}/verify`, { code })).body).toMatchObject({ state: "verified" });
    const again = await w.call("camille", "POST", "/v1/me/sender-addresses", { email: "second@example.com" });
    const second = again.body["id"] as string;
    const right = await codeOf("second@example.com");
    for (let i = 0; i < 5; i += 1) expect((await w.call("camille", "POST", `/v1/me/sender-addresses/${second}/verify`, { code: "ZZZZZZ" })).status).toBe(400);
    const sixth = await w.call("camille", "POST", `/v1/me/sender-addresses/${second}/verify`, { code: right });
    expect(sixth.status, "after five wrong codes, even the right code is refused").toBe(403);
    expect((sixth.body["error"] as { retryAfterSeconds?: number }).retryAfterSeconds).toBeGreaterThan(0);
    const list = await w.call("camille", "GET", "/v1/me/sender-addresses");
    expect((list.body["items"] as Array<{ id: string; verified: boolean }>).map((a) => [a.id === id, a.verified]).sort()).toEqual([[false, false], [true, true]]);
  });

  it("SVC-NOTICES-062 NOTE-38 an AI tool's request writes nothing until the person taps; another person cannot answer it", async () => {
    await w.db.pool.query(
      `INSERT INTO pending_confirmation (id, organisation_id, entity_id, person_id, action, subject_type, subject_id, asked_by_grant_id, state, expires_at)
       VALUES ('pcf_notedelvaux1', $1, $2, $3, 'approve', 'bill', $4, 'dtk_noteclaude01', 'waiting', $5)`,
      [ORG, ENT.aurore, PERSON.marc, BILL, new Date(Date.parse(w.ports.clock.now()) + 600_000).toISOString()],
    );
    expect((await w.call("camille", "POST", "/v1/confirmations/pcf_notedelvaux1", { decision: "confirm" })).status).toBe(404);
    expect(decided, "nothing decided before the waiting person's own tap").toEqual([]);
    expect((await w.call("marc", "POST", "/v1/confirmations/pcf_notedelvaux1", { decision: "confirm" })).body).toMatchObject({ state: "confirmed" });
    expect(decided).toEqual([`${PERSON.marc}:${BILL}:approve`]);
    expect((await w.call("marc", "POST", "/v1/confirmations/pcf_notedelvaux1", { decision: "confirm" })).status, "answered once").toBe(409);
  });

  it("SVC-NOTICES-063 budgets' spend-limit alerts reach a member (BUD-H12): budget_threshold and spend_limit_alert, once per dedupe key", async () => {
    for (const kind of ["budget_threshold", "spend_limit_alert"]) {
      const first = await areaPort("notices").send({ organisationId: ORG, entityId: ENT.aurore, recipientPersonId: PERSON.camille, kind, subjectType: "none", subjectId: null, facts: { limitId: "lim_noteaurfuel", percent: 90 }, dedupeKey: `budgets.limit:${kind}:90` });
      const second = await areaPort("notices").send({ organisationId: ORG, entityId: ENT.aurore, recipientPersonId: PERSON.camille, kind, subjectType: "none", subjectId: null, facts: { limitId: "lim_noteaurfuel", percent: 90 }, dedupeKey: `budgets.limit:${kind}:90` });
      expect([first.created, second.created, first.noticeId.startsWith("ntc_"), second.noticeId]).toEqual([true, false, true, first.noticeId]);
    }
    // What Camille gets: two notices (not four), on Aurore, with their own titles, each delivered once per channel.
    const mine = (await w.call("camille", "GET", "/v1/notices")).body["notices"] as Array<Record<string, unknown>>;
    expect(mine.map((n) => [n["kind"], n["title"], n["entityId"], n["group"]]).sort()).toEqual([
      ["budget_threshold", "Budget at 90%", ENT.aurore, "personal"],
      ["spend_limit_alert", "Your limit is at 90%", ENT.aurore, "personal"],
    ]);
    const perChannel = (await w.db.pool.query(`SELECT notice_id, channel, count(*)::int AS n FROM notice_delivery GROUP BY 1, 2 HAVING count(*) > 1`)).rows;
    expect(perChannel, "the second send added no delivery").toEqual([]);
  });

  it("SVC-NOTICES-064 a supplier's portal comment gives the payer a notice (BILL-76) with its texts and push; a subject type the contract lists is stored, one it lacks is kept in the facts", async () => {
    const r = await areaPort("notices").send({ organisationId: ORG, entityId: ENT.aurore, recipientPersonId: PERSON.camille, kind: "supplier_comment", subjectType: "bill", subjectId: BILL, facts: { supplier: "Delvaux Transport", number: "DT-2026-121" }, dedupeKey: "portal-comment:1" });
    expect(r.created).toBe(true);
    const comment = ((await w.call("camille", "GET", "/v1/notices")).body["notices"] as Array<Record<string, unknown>>).find((n) => n["id"] === r.noticeId);
    expect(comment).toMatchObject({ kind: "supplier_comment", group: "approvals_bills", title: "Delvaux Transport wrote a comment", body: "On DT-2026-121: answer it in tramp", subjectType: "bill", subjectId: BILL, linkPath: `/bills/${BILL}` });
    expect((await w.db.pool.query(`SELECT state, target FROM notice_delivery WHERE notice_id = $1 AND channel = 'push'`, [r.noticeId])).rows).toEqual([{ state: "sent", target: "phone-camille" }]);
    // A subject type the contract's list holds (trip) is stored as it is; one it lacks (an approval flow's supplier_change) is kept in the facts.
    const trip = await areaPort("notices").send({ organisationId: ORG, entityId: ENT.aurore, recipientPersonId: PERSON.camille, kind: "travel_itinerary", subjectType: "trip", subjectId: SUBJECT.trip, facts: { tripName: "Lisbon" }, dedupeKey: "trip:1" });
    const change = await areaPort("notices").send({ organisationId: ORG, entityId: ENT.aurore, recipientPersonId: PERSON.marc, kind: "approval_needed", subjectType: "supplier_change", subjectId: SUBJECT.supplier_change, facts: { supplier: "Delvaux Transport" }, dedupeKey: "change:1" });
    const stored = async (id: string) => (await w.db.pool.query<{ subject_type: string; subject_id: string; link_path: string; facts: Record<string, unknown> }>(`SELECT subject_type, subject_id, link_path, facts FROM notice WHERE id = $1`, [id])).rows[0];
    expect(await stored(trip.noticeId)).toMatchObject({ subject_type: "trip", subject_id: SUBJECT.trip, link_path: `/trips/${SUBJECT.trip}`, facts: { tripName: "Lisbon" } });
    expect(await stored(change.noticeId)).toMatchObject({ subject_type: "none", subject_id: SUBJECT.supplier_change, facts: { subjectType: "supplier_change", supplier: "Delvaux Transport" } });
  });
});
