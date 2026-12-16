/**
 * svc-notices, the P1 rows of docs/spec/notifications.md section 3 (NOTE-01, 03, 10, 13, 26, 27, 29, 31, 32, 34), on the
 * REAL service over a throwaway Postgres at 0004 (fixture.ts). Each test is named by its row id and asserts that row's
 * "Check that can fail" where this part owns it. The approval engine (svc-approvals) and the chat adapters
 * (slack-channel, teams-channel) are stand-ins registered on their real seams, and say so.
 * Ids SVC-NOTICES-001 to SVC-NOTICES-019 (docs/DIGEST-V2.md "Test id ranges per lane").
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearSink, sinkEmails } from "../../../src/areas/notices/channels/email-sink.js";
import { noticeLink } from "../../../src/areas/notices/channels/deliver.js";
import { registerChatChannel, registerChatInbound, type ChatMessage } from "../../../src/areas/notices/channels/registry.js";
import { ApiFailure } from "../../../src/ports/index.js";
import { areaPort, registerAreaPort } from "../../../src/ports/v2/index.js";
import { BILL, ENT, MOVEMENT, ORG, PAY_BACK, PERSON, SLACK_CON, TEAMS_CON, slackHeaders, startNoticeWorld, type NoticeWorld , canRun } from "./fixture.js";

let w: NoticeWorld;
const posted: ChatMessage[] = [];
const decided: Array<{ personId: string; subject: string; verdict: string }> = [];
const SECRET = "s".repeat(32);
const off: Array<() => void> = [];
type SendInput = Parameters<ReturnType<typeof areaPort<"notices">>["send"]>[0];
const send = (o: Partial<SendInput>) =>
  areaPort("notices").send({ organisationId: ORG, entityId: ENT.aurore, recipientPersonId: PERSON.camille, kind: "document_missing", subjectType: "movement", subjectId: MOVEMENT, facts: { supplier: "Garage Nordique", amount: { cents: 173140, currency: "EUR" }, paidOn: "2026-10-17" }, dedupeKey: `t:${Math.random()}`, ...o });
const deliveries = async (noticeId: string) => (await w.db.pool.query<{ channel: string; state: string; target: string }>(`SELECT channel, state, target FROM notice_delivery WHERE notice_id = $1 ORDER BY channel`, [noticeId])).rows;
const pushCount = async () => (await w.ports.push.sent()).length;
const slack = async (body: object, age = 0) => {
  const text = JSON.stringify(body);
  const now = Math.floor(Date.parse(w.ports.clock.now()) / 1000) - age;
  const res = await w.app.inject({ method: "POST", url: "/v1/inbound/slack", payload: text, headers: slackHeaders(SECRET, text, now) });
  return { status: res.statusCode, body: JSON.parse(res.body) as Record<string, unknown> };
};
const teams = (body: object, token: string) => w.call(null, "POST", "/v1/inbound/teams", body, { authorization: `Bearer ${token}` });

describe.skipIf(!canRun())("svc-notices P1 rows on a throwaway Postgres", () => {
  beforeAll(async () => {
    w = await startNoticeWorld("notices_p1");
    const chat = (channel: "slack" | "teams") => ({
      channel,
      send: async (m: ChatMessage) => (posted.push(m), { providerMessageId: `${channel}-${posted.length}` }),
      listChannels: async () => [{ id: "C05FINANCE", name: "#finance", private: false, sharedWithOtherCompany: false }, { id: "C09SHARED", name: "#with-client", private: false, sharedWithOtherCompany: true }],
      listUsers: async () => [{ id: "U02CAMILLE", email: "camille@tramp-note.example", name: "Camille" }, { id: "U-NOBODY", email: "stranger@elsewhere.example", name: "Stranger" }],
    });
    off.push(
      registerChatChannel(chat("slack")),
      registerChatChannel(chat("teams")),
      registerChatInbound({ channel: "slack", signingSecret: () => SECRET }),
      registerChatInbound({ channel: "teams", signingSecret: () => null, tokenValid: async (a) => a === "Bearer bot-token-ok" }),
      // A stand-in of svc-approvals' engine on its real seam: the creator of the Delvaux bill may not approve it (CC24).
      registerAreaPort("approvals", {
        submit: async () => ({ flowId: "aflw_stand0001", state: "waiting" }),
        stateOf: async () => null,
        decide: async ({ session, subjectType, subjectId, verdict }) => {
          if (session.personId === PERSON.camille) throw new ApiFailure("not_allowed", "the creator of a bill cannot approve it");
          decided.push({ personId: session.personId, subject: `${subjectType}:${subjectId}`, verdict });
          return { flowId: "aflw_stand0001", state: verdict === "approve" ? "approved" : "rejected" };
        },
      }, { standIn: true }), // the merged approvals part registers the real port at load
    );
  }, 180_000);
  afterAll(async () => {
    for (const u of off) u();
    await w?.stop();
  });
  beforeEach(async () => {
    posted.length = 0;
    decided.length = 0;
    clearSink();
    await w.db.pool.query(`DELETE FROM notice_delivery; DELETE FROM notice; DELETE FROM notice_preference; UPDATE organisation SET channels_off = '{}'; UPDATE connection SET teams_app_installed = false WHERE id = '${TEAMS_CON}'`);
  });

  it("SVC-NOTICES-001 NOTE-01 a document_missing notice for Camille with push and Slack on writes 1 notice, and her phone and Slack each show it once", async () => {
    const before = await pushCount();
    const r = await send({});
    expect((await w.db.pool.query(`SELECT count(*)::int AS n FROM notice`)).rows[0]).toEqual({ n: 1 });
    expect((await deliveries(r.noticeId)).filter((d) => d.state === "sent").map((d) => d.channel).sort()).toEqual(["push", "slack"]);
    expect((await pushCount()) - before).toBe(1);
    expect(posted.map((m) => m.target)).toEqual(["U02CAMILLE"]);
    expect(sinkEmails()).toEqual([]);
  });

  it("SVC-NOTICES-002 NOTE-03 Marc turns email off for Company activity; the next monthly_report reaches him by Slack only", async () => {
    // Marc, a finance lead: rule 7.3 gives no member the Company group. Push opens a payment or a bill only (version 1).
    expect((await w.call("marc", "PUT", "/v1/me/notice-preferences", { preferences: [{ group: "company", channel: "email", on: false }] })).status).toBe(200);
    const r = await send({ recipientPersonId: PERSON.marc, entityId: null, kind: "monthly_report", subjectType: "none", subjectId: null, facts: { month: "November" } });
    expect(Object.fromEntries((await deliveries(r.noticeId)).map((d) => [d.channel, d.state]))).toMatchObject({ email: "skipped_person_off", slack: "sent" });
    expect(sinkEmails()).toEqual([]);
  });

  it("SVC-NOTICES-003 NOTE-10 the push of a Garage Nordique notice opens Payment for its movement; signed out, its link asks for sign-in first", async () => {
    const r = await send({});
    expect((await w.ports.push.sent()).at(-1)?.target).toEqual({ kind: "movement", movementId: MOVEMENT });
    const path = new URL(noticeLink(w.env, { id: r.noticeId })).pathname;
    expect((await w.call(null, "GET", path)).body).toEqual({ action: "sign_in", next: path });
    expect((await w.call("camille", "GET", path)).body).toMatchObject({ action: "open", path: `/movements/${MOVEMENT}` });
    expect((await w.call("marc", "GET", path)).status).toBe(404);
  });

  it("SVC-NOTICES-004 NOTE-13 Marc's notices list the Delvaux bill and Ines's pay-back; approving the pay-back from its notice goes through the one engine as Marc", async () => {
    await send({ recipientPersonId: PERSON.marc, kind: "bill_to_approve", subjectType: "bill", subjectId: BILL, facts: { supplier: "Delvaux Transport" } });
    await send({ recipientPersonId: PERSON.marc, kind: "approval_needed", subjectType: "pay_back", subjectId: PAY_BACK, facts: { supplier: "Ines" } });
    const list = await w.call("marc", "GET", "/v1/notices");
    expect((list.body["notices"] as Array<{ linkPath: string }>).map((n) => n.linkPath).sort()).toEqual([`/bills/${BILL}`, `/pay-backs/${PAY_BACK}`]);
    expect(await slack({ type: "block_actions", user: { id: "U01MARC" }, actions: [{ action_id: "approve", value: `pay_back:${PAY_BACK}` }] })).toMatchObject({ status: 200, body: { text: "Approved by you" } });
    expect(decided).toEqual([{ personId: PERSON.marc, subject: `pay_back:${PAY_BACK}`, verdict: "approve" }]);
  });

  it("SVC-NOTICES-005 NOTE-26 the organisation's Slack shows 'connected to Aurore Group', its channel list comes through the Slack adapter, a channel shared with another company is refused and not saved, an internal one is saved", async () => {
    const settings = await w.call("marc", "GET", "/v1/organisation/notice-settings");
    expect((settings.body["channels"] as Array<{ channel: string }>).find((c) => c.channel === "slack")).toMatchObject({ state: "connected", workspace: "Aurore Group" });
    const list = await w.call("marc", "GET", `/v1/connections/${SLACK_CON}/chat-channels`);
    expect((list.body["channels"] as Array<{ id: string }>).map((c) => c.id)).toEqual(["C05FINANCE", "C09SHARED"]);
    const shared = await w.call("marc", "PUT", `/v1/connections/${SLACK_CON}/channel-rules`, { rules: [{ purpose: "business_activity", channelId: "C09SHARED", kindsOn: ["bill_to_approve"], entityIds: [] }] });
    expect([shared.status, shared.body["error"]], "a channel shared with another company").toMatchObject([400, { code: "invalid", message: "This channel is shared with another company. Pick an internal channel." }]);
    expect((await w.db.pool.query(`SELECT count(*)::int AS n FROM chat_channel_rule`)).rows[0], "no rule saved").toEqual({ n: 0 });
    const internal = await w.call("marc", "PUT", `/v1/connections/${SLACK_CON}/channel-rules`, { rules: [{ purpose: "business_activity", channelId: "C05FINANCE", kindsOn: ["bill_to_approve"], entityIds: [] }] });
    expect(internal.status, JSON.stringify(internal.body)).toBe(200);
    expect((await w.db.pool.query(`SELECT channel_id FROM chat_channel_rule`)).rows).toEqual([{ channel_id: "C05FINANCE" }]);
    await w.db.pool.query(`DELETE FROM chat_channel_rule`);
  });

  it("SVC-NOTICES-006 NOTE-27 Sync people links Camille's Slack user by email; a Slack user with no tramp person gets no message", async () => {
    await w.db.pool.query(`UPDATE person SET slack_user_id = NULL WHERE id = $1`, [PERSON.camille]);
    const r = await w.call("marc", "POST", `/v1/connections/${SLACK_CON}/sync-people`, {});
    expect(r.body).toMatchObject({ linked: 1, notFound: [{ id: "U-NOBODY", name: "Stranger" }] });
    expect((await w.db.pool.query(`SELECT slack_user_id FROM person WHERE id = $1`, [PERSON.camille])).rows[0]).toEqual({ slack_user_id: "U02CAMILLE" });
    expect(await slack({ type: "block_actions", user: { id: "U-NOBODY" }, actions: [{ action_id: "approve", value: `bill:${BILL}` }] })).toMatchObject({ body: { text: "Link your account in tramp first" } });
    expect(decided).toEqual([]);
  });

  it("SVC-NOTICES-007 NOTE-29 Marc's Approve on the Delvaux message writes his approval; Camille, its creator, gets 'You cannot do this.'", async () => {
    expect((await slack({ type: "block_actions", user: { id: "U01MARC" }, actions: [{ action_id: "approve", value: `bill:${BILL}` }] })).body).toMatchObject({ text: "Approved by you" });
    expect(decided).toEqual([{ personId: PERSON.marc, subject: `bill:${BILL}`, verdict: "approve" }]);
    expect((await slack({ type: "block_actions", user: { id: "U02CAMILLE" }, actions: [{ action_id: "approve", value: `bill:${BILL}` }] })).body).toEqual({ text: "You cannot do this." });
    expect((await slack({ type: "block_actions", user: { id: "U01MARC" }, actions: [{ action_id: "approve", value: `bill:${BILL}` }] }, 360)).status, "6 minutes old").toBe(401);
  });

  it("SVC-NOTICES-008 NOTE-31 a photo sent in Slack: blocked on the slack-channel adapter (no file download seam yet); nothing is stored", async () => {
    expect((await slack({ type: "event_callback", user: { id: "U02CAMILLE" }, event: { type: "file_shared" } })).status).toBe(200);
    expect((await w.db.pool.query(`SELECT count(*)::int AS n FROM document`)).rows[0]).toEqual({ n: 0 });
  });

  it("SVC-NOTICES-009 NOTE-32 without the app added to a team, Teams says 'add tramp to a team in Teams' and posts nothing", async () => {
    const settings = await w.call("marc", "GET", "/v1/organisation/notice-settings");
    expect((settings.body["channels"] as Array<{ channel: string }>).find((c) => c.channel === "teams")).toMatchObject({ state: "app_not_in_team", hint: "add tramp to a team in Teams" });
    const r = await send({ recipientPersonId: PERSON.marc, kind: "bill_to_approve", subjectType: "bill", subjectId: BILL, facts: { supplier: "Delvaux Transport" } });
    expect((await deliveries(r.noticeId)).find((d) => d.channel === "teams")?.state).toBe("skipped_no_target");
    expect(posted.filter((m) => m.target === "a:marc-aurore")).toEqual([]);
  });

  it("SVC-NOTICES-010 NOTE-34 Marc's Approve card on the Delvaux bill writes his approval and the card reads 'Approved by you'", async () => {
    await w.db.pool.query(`UPDATE connection SET teams_app_installed = true WHERE id = '${TEAMS_CON}'`);
    const r = await send({ recipientPersonId: PERSON.marc, kind: "bill_to_approve", subjectType: "bill", subjectId: BILL, facts: { supplier: "Delvaux Transport" } });
    expect((await deliveries(r.noticeId)).find((d) => d.channel === "teams")?.state).toBe("sent");
    expect((await teams({ from: { id: "a:marc-user" }, value: { action: "approve", subject: `bill:${BILL}` } }, "bot-token-ok")).body).toMatchObject({ text: "Approved by you" });
    expect((await teams({ from: { id: "a:marc-user" }, value: { action: "approve", subject: `bill:${BILL}` } }, "forged")).status).toBe(401);
    expect(decided).toHaveLength(1);
  });
});
