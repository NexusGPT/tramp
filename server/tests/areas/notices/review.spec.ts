/**
 * svc-notices, the promises of the independent read (plan-v2/review-svc-notices-tests.md): an outside message never
 * leaves without the person's tap, scope (organisation, subject entity, role), a person's choices and the organisation's
 * channels off, the signed link and unsubscribe through their routes, the delivery rows of the calling parts' kinds,
 * a failed delivery with its resend and retry, the confirmation's refuse and expiry, the sender lockout per organisation;
 * then the second read (plan-v2/review-svc-notices-tests-2.md): the tap on a real draft, a refused subject, the
 * recipient's organisation alone, the 21 calling parts' kinds, forged unsubscribe tokens, the test notice, the scope
 * of the outside-message list and of the delivery log, the sender code's 15 minutes; then the kinds svc-expenses and
 * svc-security-sign-in already send; then the third read: a tap bound to its draft and subject, the mailbox failure's
 * undo, no send by a developer key or an AI tool. Ids SVC-NOTICES-080 to 103.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { noticeLink, unsubscribeLink } from "../../../src/areas/notices/channels/deliver.js";
import { sinkEmails } from "../../../src/areas/notices/channels/email-sink.js";
import { registerChatChannel, type ChatMessage } from "../../../src/areas/notices/channels/registry.js";
import { sign } from "../../../src/areas/notices/domain/tokens.js";
import { jobs } from "../../../src/areas/notices/jobs.js";
import { noticeEvents } from "../../../src/areas/notices/register.js";
import { loadSession, registerRolePolicy } from "../../../src/core/access.js";
import { areaPort, registerAreaPort, registerTokenAuthenticator } from "../../../src/ports/v2/index.js";
import { BILL, ENT, MOVEMENT, ORG, OTHER, PAY_BACK, PERSON, SUBJECT, addPerson, canRun, startNoticeWorld, type NoticeWorld } from "./fixture.js";

let w: NoticeWorld;
const posted: ChatMessage[] = [];
let slackDown = false;
const decided: string[] = [];
const off: Array<() => void> = [];
type SendInput = Parameters<ReturnType<typeof areaPort<"notices">>["send"]>[0];
const send = (o: Partial<SendInput>) =>
  areaPort("notices").send({ organisationId: ORG, entityId: ENT.aurore, recipientPersonId: PERSON.camille, kind: "document_missing", subjectType: "movement", subjectId: MOVEMENT, facts: { supplier: "Garage Nordique" }, dedupeKey: `r:${Math.random()}`, ...o });
const rows = async (noticeId: string) =>
  Object.fromEntries((await w.db.pool.query<{ channel: string; state: string; target: string }>(`SELECT channel, state, target FROM notice_delivery WHERE notice_id = $1`, [noticeId])).rows.map((d) => [d.channel, `${d.state} ${d.target}`]));
const pushes = async () => (await w.ports.push.sent()).length;
const NONE = { noticeId: "none", created: false };
const noticeCount = async () => (await w.db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM notice`)).rows[0]?.n;
const codeOf = (r: { status: number; body: Record<string, unknown> }) => [r.status, (r.body["error"] as { code?: string } | undefined)?.code];

// An outside message (5.13) and its one-use taps (5.12): a real draft, as draftOutsideMessage or an AI tool writes it.
const SUPPLIER = "factures@garage-nordique.example";
const MAILBOX = "compta@aurore-note.example";
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
async function seedDraft(id: string): Promise<void> {
  await w.db.pool.query(`UPDATE entity SET mailbox = $2 WHERE id = $1`, [ENT.aurore, MAILBOX]);
  await w.db.pool.query(
    `INSERT INTO request (id, entity_id, kind, subject_type, subject_id, channel, to_address, subject_line, text, state, drafted_by)
     VALUES ($1, $2, 'supplier_document', 'movement', $3, 'email', $4, 'Invoice for your payment of 17 Oct', 'Hello, could you send us the invoice for the 1,731.40 EUR paid on 17 October?', 'draft', 'ai')`,
    [id, ENT.aurore, MOVEMENT, SUPPLIER],
  );
}
/**
 * A tap of `person` on draft `draft` about `subject` (the draft's own, the Garage Nordique payment, unless named), valid
 * `minutes` from now (negative: expired), as the draft's answer hands it out.
 */
async function seedTap(person: string, token: string, draft: string, minutes = 15, subject = { type: "movement", id: MOVEMENT }): Promise<void> {
  await w.db.pool.query(
    `INSERT INTO tap_token (token_sha256, person_id, movement_id, subject_type, subject_id, outside_message_id, expires_at, created_at)
     VALUES ($1, $2, NULL, $7, $3, $4, $5::timestamptz + make_interval(mins => $6), $5::timestamptz - interval '20 minutes')`,
    [sha(token), person, subject.id, draft, w.ports.clock.now(), minutes, subject.type],
  );
}
const draftState = async (id: string) => (await w.db.pool.query(`SELECT state, sent_by FROM request WHERE id = $1`, [id])).rows[0];
const tapUsed = async (token: string) => (await w.db.pool.query<{ used: boolean }>(`SELECT used_at IS NOT NULL AS used FROM tap_token WHERE token_sha256 = $1`, [sha(token)])).rows[0]?.used;

/**
 * The kinds the calling parts send, as handoff docs/lanes/svc-notices.md names them (21), each with the subject its
 * part sends (read from that part's code) and a person who may receive it: [kind, recipient, subjectType, subjectId, entityId].
 */
const NORA = "per_notenora001";
const CALLING_KINDS = [
  "ai_spike", "ai_limit_alert", "ai_weekly_summary", "approval_needed", "bill_reminder", "budget_threshold", "balance_alert", "close_report_ready",
  "coding_waiting_for_spender", "expense_missing", "document_missing", "purchase_order_transferred_away", "purchase_order_transferred_to_you",
  "export_ready", "sign_in_alert", "contract_reminder", "travel_itinerary", "travel_booking_out_of_policy", "travel_change_out_of_policy",
  "spend_limit_alert", "supplier_comment",
];
const CALLERS: Array<[string, string, string, string | null, string | null]> = [
  ["ai_spike", PERSON.marc, "ai_spike", SUBJECT.ai_spike, null],
  ["ai_limit_alert", NORA, "ai_limit_alert", SUBJECT.ai_limit_alert, null],
  ["ai_weekly_summary", PERSON.marc, "ai_briefing", null, null],
  ["approval_needed", PERSON.marc, "pay_back", PAY_BACK, ENT.aurore],
  ["bill_reminder", PERSON.marc, "bill", BILL, ENT.aurore],
  ["budget_threshold", NORA, "budget_line", SUBJECT.budget_line, ENT.aurore],
  ["balance_alert", PERSON.marc, "cash_account", SUBJECT.cash_account, ENT.aurore],
  ["close_report_ready", PERSON.marc, "reconciliation", SUBJECT.reconciliation, ENT.aurore],
  ["coding_waiting_for_spender", PERSON.camille, "movement", MOVEMENT, ENT.aurore],
  ["expense_missing", PERSON.camille, "expense", SUBJECT.expense, ENT.aurore],
  ["document_missing", PERSON.camille, "expense", SUBJECT.expense, ENT.aurore],
  ["purchase_order_transferred_away", PERSON.ines, "purchase_order", SUBJECT.purchase_order, ENT.aurore],
  ["purchase_order_transferred_to_you", PERSON.camille, "purchase_order", SUBJECT.purchase_order, ENT.aurore],
  ["export_ready", NORA, "export_run", SUBJECT.export_run, ENT.aurore],
  ["sign_in_alert", PERSON.camille, "sign_in", SUBJECT.sign_in, null],
  ["contract_reminder", NORA, "contract", SUBJECT.contract, ENT.aurore],
  ["travel_itinerary", PERSON.camille, "trip", SUBJECT.trip, ENT.aurore],
  ["travel_booking_out_of_policy", PERSON.marc, "trip", SUBJECT.trip, ENT.aurore],
  ["travel_change_out_of_policy", PERSON.marc, "trip", SUBJECT.trip, ENT.aurore],
  ["spend_limit_alert", PERSON.camille, "none", null, ENT.aurore],
  ["supplier_comment", PERSON.marc, "bill", BILL, ENT.aurore],
];

describe.skipIf(!canRun())("svc-notices: the promises of the independent read", () => {
  beforeAll(async () => {
    w = await startNoticeWorld("notices_review");
    off.push(
      registerChatChannel({
        channel: "slack",
        send: async (m) => {
          if (slackDown) throw new Error("slack_down");
          posted.push(m);
          return { providerMessageId: `slack-${posted.length}` };
        },
      }),
      registerAreaPort("approvals", {
        submit: async () => ({ flowId: "aflw_stand0001", state: "waiting" }),
        stateOf: async () => null,
        decide: async ({ session, subjectId, verdict }) => (decided.push(`${session.personId}:${subjectId}:${verdict}`), { flowId: "aflw_stand0001", state: verdict }),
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
    slackDown = false;
    await w.db.pool.query(`DELETE FROM notice_delivery; DELETE FROM notice; DELETE FROM notice_preference; DELETE FROM pending_confirmation; DELETE FROM sender_address; UPDATE organisation SET channels_off = '{}'`);
  });

  it("SVC-NOTICES-080 promise 1: a real AI draft leaves only with its own person's tap; no tap, a forged, another person's, an expired or a replayed tap sends nothing", async () => {
    const DRAFT = "req_notegarage1117";
    await seedDraft(DRAFT);
    await seedTap(PERSON.camille, "tap_camille_fresh_0001", DRAFT);
    await seedTap(PERSON.ines, "tap_ines_fresh_00000001", DRAFT);
    await seedTap(PERSON.camille, "tap_camille_expired_01", DRAFT, -1);
    const mails = async () => (await w.ports.mail.sent()).filter((m) => m.to === SUPPLIER);
    const sendAs = (who: "camille" | "ines", tapToken: string) => w.call(who, "POST", "/v1/outside-messages", { outsideMessageId: DRAFT, tapToken });
    expect(codeOf(await w.call("camille", "POST", "/v1/outside-messages", { outsideMessageId: DRAFT })), "no tap token").toEqual([400, "invalid"]);
    expect(codeOf(await sendAs("camille", "tap_forged_000000000001")), "a forged tap").toEqual([403, "not_allowed"]);
    expect(codeOf(await sendAs("camille", "tap_ines_fresh_00000001")), "Ines's tap in Camille's hands").toEqual([403, "not_allowed"]);
    expect(codeOf(await sendAs("ines", "tap_camille_fresh_0001")), "Camille's tap in Ines's hands").toEqual([403, "not_allowed"]);
    expect(codeOf(await sendAs("camille", "tap_camille_expired_01")), "an expired tap").toEqual([403, "not_allowed"]);
    expect(await mails(), "nothing left before the right tap").toEqual([]);
    expect((await w.db.pool.query(`SELECT state, sent_by FROM request WHERE id = $1`, [DRAFT])).rows[0], "the AI's draft waits").toEqual({ state: "draft", sent_by: null });

    const sent = await sendAs("camille", "tap_camille_fresh_0001");
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    expect(sent.body).toMatchObject({ id: DRAFT, state: "sent", sentBy: PERSON.camille, toAddress: SUPPLIER, fromMailbox: MAILBOX, subjectLine: "Invoice for your payment of 17 Oct" });
    expect((await mails()).map((m) => [m.from, m.subject])).toEqual([[MAILBOX, "Invoice for your payment of 17 Oct"]]);

    expect(codeOf(await sendAs("camille", "tap_camille_fresh_0001")), "the same tap replayed").toEqual([403, "not_allowed"]);
    expect(codeOf(await sendAs("ines", "tap_ines_fresh_00000001")), "a second person's own tap after the send").toEqual([409, "conflict"]);
    expect(await mails(), "still one message").toHaveLength(1);
    expect((await w.db.pool.query(`SELECT state, sent_by FROM request WHERE id = $1`, [DRAFT])).rows[0]).toEqual({ state: "sent", sent_by: PERSON.camille });
  });

  it("SVC-NOTICES-081 promise 2: a caller sending entityId null about an Aurore payment does not reach Lea (Lumen only); the out_of_scope line is written", async () => {
    expect(await send({ recipientPersonId: PERSON.lea, entityId: null })).toEqual({ noticeId: "none", created: false });
    expect(noticeEvents().at(-1)).toMatchObject({ event: "notice.out_of_scope", personId: PERSON.lea, entityId: ENT.aurore });
    expect(await send({ recipientPersonId: PERSON.camille, entityId: null })).toMatchObject({ created: true });
  });

  it("SVC-NOTICES-082 promise 2: another organisation's person never gets a notice, nor a person about another organisation's payment", async () => {
    const before = await pushes();
    expect(await send({ recipientPersonId: PERSON.bob })).toEqual({ noticeId: "none", created: false });
    expect(await send({ organisationId: OTHER.org, entityId: OTHER.ent, recipientPersonId: PERSON.bob, subjectId: MOVEMENT })).toEqual({ noticeId: "none", created: false });
    expect(await send({ recipientPersonId: PERSON.marc, entityId: null, subjectId: OTHER.movement })).toEqual({ noticeId: "none", created: false });
    expect(await pushes()).toBe(before);
    expect((await w.db.pool.query(`SELECT count(*)::int AS n FROM notice`)).rows[0]).toEqual({ n: 0 });
  });

  it("SVC-NOTICES-083 promise 2 (role, rule 7.3): a member gets no Bank and cash notice; a finance lead does", async () => {
    const alert = { kind: "balance_alert", subjectType: "none", subjectId: null, entityId: ENT.aurore, facts: { account: "BNP 2204" } };
    expect(await send({ ...alert, recipientPersonId: PERSON.camille })).toEqual({ noticeId: "none", created: false });
    expect(await send({ ...alert, recipientPersonId: PERSON.marc })).toMatchObject({ created: true });
  });

  it("SVC-NOTICES-084 promise 3: Camille turns push and Slack off for her own notices; the next one reaches neither", async () => {
    await w.db.pool.query(`UPDATE person SET slack_user_id = 'U02CAMILLE' WHERE id = $1`, [PERSON.camille]);
    expect((await w.call("camille", "PUT", "/v1/me/notice-preferences", { preferences: [{ group: "personal", channel: "push", on: false }, { group: "personal", channel: "slack", on: false }] })).status).toBe(200);
    const before = await pushes();
    const r = await send({});
    expect(await rows(r.noticeId)).toMatchObject({ push: "skipped_person_off phone-camille", slack: "skipped_person_off U02CAMILLE" });
    expect([await pushes(), posted.length]).toEqual([before, 0]);
  });

  it("SVC-NOTICES-085 promise 3: with Slack off for the organisation, a person cannot turn Slack on (invalid), and her next notice skips Slack", async () => {
    await w.db.pool.query(`UPDATE organisation SET channels_off = '{slack}' WHERE id = $1`, [ORG]);
    const r = await w.call("camille", "PUT", "/v1/me/notice-preferences", { preferences: [{ group: "personal", channel: "slack", on: true }] });
    expect([r.status, (r.body["error"] as { code?: string })?.code]).toEqual([400, "invalid"]);
    const next = await send({});
    expect(await rows(next.noticeId)).toMatchObject({ slack: "skipped_org_off U02CAMILLE", push: "sent phone-camille" });
    expect(posted).toEqual([]);
  });

  it("SVC-NOTICES-086 promise 3: one-click unsubscribe turns that group off for that channel only; a security token is refused", async () => {
    const link = unsubscribeLink(w.env, { personId: PERSON.marc, group: "approvals_bills", channel: "email", mandatory: false });
    expect(link).not.toBeNull();
    expect((await w.call(null, "POST", new URL(link ?? "").pathname, {})).status).toBe(200);
    const r = await send({ recipientPersonId: PERSON.marc, kind: "bill_to_approve", subjectType: "bill", subjectId: BILL });
    expect(await rows(r.noticeId)).toMatchObject({ email: "skipped_person_off marc@tramp-note.example", push: "sent phone-marc" });
    const security = sign(w.env.TRAMP_FILES_LINK_SECRET ?? "", "unsubscribe", [PERSON.marc, "security", "email"]);
    expect((await w.call(null, "POST", `/v1/unsubscribe/${security}`, {})).status).toBe(400);
  });

  it("SVC-NOTICES-087 promise 5: the link route checks the mac: a changed mac, or Camille's mac on another notice's id, opens nothing", async () => {
    const a = await send({});
    const b = await send({});
    const good = new URL(noticeLink(w.env, { id: a.noticeId })).pathname;
    expect((await w.call("camille", "GET", good)).status).toBe(200);
    const mac = good.slice(good.lastIndexOf(".") + 1);
    const changed = `${mac.slice(0, 5)}${mac[5] === "A" ? "B" : "A"}${mac.slice(6)}`;
    expect((await w.call("camille", "GET", `/v1/links/${a.noticeId}.${changed}`)).status, "a changed mac").toBe(404);
    expect((await w.call("camille", "GET", `/v1/links/${b.noticeId}.${mac}`)).status, "a mac kept, the id swapped").toBe(404);
  });

  it("SVC-NOTICES-088 promise 6: the delivery rows of three calling parts' kinds (bills-intake, approvals, travel)", async () => {
    await w.db.pool.query(`UPDATE person SET slack_user_id = 'U01MARC' WHERE id = $1`, [PERSON.marc]);
    const bill = await send({ recipientPersonId: PERSON.marc, kind: "bill_reminder", subjectType: "bill", subjectId: BILL });
    expect(await rows(bill.noticeId)).toMatchObject({ push: "sent phone-marc", email: "sent marc@tramp-note.example", slack: "sent U01MARC" });
    const payBack = await send({ recipientPersonId: PERSON.marc, kind: "approval_needed", subjectType: "pay_back", subjectId: PAY_BACK });
    expect(await rows(payBack.noticeId)).toMatchObject({ push: "skipped_no_target none", email: "sent marc@tramp-note.example", slack: "sent U01MARC" });
    const trip = await send({ kind: "travel_itinerary", subjectType: "trip", subjectId: SUBJECT.trip, facts: { tripName: "Lisbon" } });
    expect(await rows(trip.noticeId)).toMatchObject({ push: "skipped_no_target none", email: "skipped_person_off camille@tramp-note.example", slack: "sent U02CAMILLE" });
  });

  it("SVC-NOTICES-089 promise 6: a failed Slack delivery is recorded with its error; resend sends it once; a second resend answers conflict; the retry job sends the next", async () => {
    await w.db.pool.query(`UPDATE person SET slack_user_id = 'U01MARC' WHERE id = $1`, [PERSON.marc]);
    slackDown = true;
    const r = await send({ recipientPersonId: PERSON.marc, kind: "bill_to_approve", subjectType: "bill", subjectId: BILL });
    const failed = (await w.db.pool.query<{ id: string; state: string; error_code: string; attempts: number }>(`SELECT id, state, error_code, attempts::int AS attempts FROM notice_delivery WHERE notice_id = $1 AND channel = 'slack'`, [r.noticeId])).rows[0];
    expect(failed).toMatchObject({ state: "failed", error_code: "slack_down", attempts: 1 });
    slackDown = false;
    expect((await w.call("marc", "POST", `/v1/notice-deliveries/${failed?.id}/resend`, {})).body).toMatchObject({ state: "sent" });
    expect(posted).toHaveLength(1);
    expect((await w.call("marc", "POST", `/v1/notice-deliveries/${failed?.id}/resend`, {})).status).toBe(409);
    expect((await w.call("camille", "GET", "/v1/notice-deliveries")).status, "the log is the admin's").toBe(403);
    slackDown = true;
    const next = await send({ recipientPersonId: PERSON.marc, kind: "bill_reminder", subjectType: "bill", subjectId: BILL });
    slackDown = false;
    const job = jobs[0];
    await job?.run({ db: w.db, ports: w.ports, log: () => {} }, { today: "2026-11-17", now: w.ports.clock.now() });
    expect((await rows(next.noticeId))["slack"]).toBe("sent U01MARC");
  });

  it("SVC-NOTICES-090 the confirmation: refuse decides nothing; an expired one answers conflict", async () => {
    const expires = (ms: number) => new Date(Date.parse(w.ports.clock.now()) + ms).toISOString();
    await w.db.pool.query(
      `INSERT INTO pending_confirmation (id, organisation_id, entity_id, person_id, action, subject_type, subject_id, asked_by_grant_id, state, expires_at)
       VALUES ('pcf_noterefuse01', $1, $2, $3, 'approve', 'bill', $4, 'dtk_noteclaude01', 'waiting', $5), ('pcf_noteexpire01', $1, $2, $3, 'approve', 'bill', $4, 'dtk_noteclaude01', 'waiting', $6)`,
      [ORG, ENT.aurore, PERSON.marc, BILL, expires(600_000), expires(-60_000)],
    );
    expect((await w.call("marc", "POST", "/v1/confirmations/pcf_noterefuse01", { decision: "refuse" })).body).toMatchObject({ state: "refused" });
    expect((await w.call("marc", "POST", "/v1/confirmations/pcf_noteexpire01", { decision: "confirm" })).status).toBe(409);
    expect(decided).toEqual([]);
  });

  it("SVC-NOTICES-091 the sender lockout is per organisation: Bob's five wrong codes on the same address do not lock Camille's", async () => {
    const mine = await w.call("camille", "POST", "/v1/me/sender-addresses", { email: "shared@example.com" });
    const code = /code: ([A-Z2-9]{6})$/.exec((await w.ports.mail.sent()).filter((m) => m.to === "shared@example.com").at(-1)?.subject ?? "")?.[1] ?? "";
    const bobs = await w.call("bob", "POST", "/v1/me/sender-addresses", { email: "shared@example.com" });
    for (let i = 0; i < 5; i += 1) expect((await w.call("bob", "POST", `/v1/me/sender-addresses/${bobs.body["id"]}/verify`, { code: "ZZZZZZ" })).status).toBe(400);
    expect((await w.call("camille", "POST", `/v1/me/sender-addresses/${mine.body["id"]}/verify`, { code })).body).toMatchObject({ state: "verified" });
  });

  it("SVC-NOTICES-092 a subject id its table does not hold, or a subject type with no table, is refused: the caller's entityId never stands in", async () => {
    expect(await send({ subjectType: "movement", subjectId: "mv_noteabsent00001", entityId: ENT.aurore })).toEqual(NONE);
    expect(noticeEvents().at(-1)).toMatchObject({ event: "notice.subject_refused", subjectId: "mv_noteabsent00001", why: "not_found" });
    expect(await send({ subjectType: "garage_visit", subjectId: "gv_noteaurore0001", entityId: ENT.aurore })).toEqual(NONE);
    expect(noticeEvents().at(-1)).toMatchObject({ event: "notice.subject_refused", subjectType: "garage_visit", why: "unknown_type" });
    expect(await noticeCount()).toBe(0);
    // With no subject at all, the caller's entity is the only scope there is, and it is checked (Lea: Lumen only).
    expect(await send({ kind: "spend_limit_alert", subjectType: "none", subjectId: null, entityId: ENT.aurore, recipientPersonId: PERSON.lea })).toEqual(NONE);
    expect(await send({ kind: "spend_limit_alert", subjectType: "none", subjectId: null, entityId: ENT.aurore })).toMatchObject({ created: true });
  });

  it("SVC-NOTICES-093 promise 2, the recipient's organisation alone: an organisation-wide notice (no entity, no subject) of this organisation never reaches Bob", async () => {
    const before = await pushes();
    expect(await send({ recipientPersonId: PERSON.bob, kind: "ai_weekly_summary", subjectType: "ai_briefing", subjectId: null, entityId: null })).toEqual(NONE);
    expect(noticeEvents().at(-1)).toMatchObject({ event: "notice.no_recipient", personId: PERSON.bob });
    // The lead's case: a subject of Bob's own organisation, sent into this one (refused by two checks: the recipient's organisation and the subject's).
    expect(await send({ recipientPersonId: PERSON.bob, entityId: null, subjectId: OTHER.movement })).toEqual(NONE);
    expect([await noticeCount(), await pushes()]).toEqual([0, before]);
  });

  it("SVC-NOTICES-094 promise 6: each of the 21 calling parts' kinds, sent once as its part sends it, reaches an eligible person with a sent delivery row", async () => {
    expect(CALLERS.map((c) => c[0]).sort()).toEqual([...CALLING_KINDS].sort());
    expect(CALLING_KINDS).toHaveLength(21);
    // Nora, an accountant (rule 7.3: personal, company, security; version 1 gives an accountant the whole organisation):
    // the lead's ruling of 16 Dec, by the kinds she receives.
    await addPerson(w, { id: NORA, name: "Nora", role: "accountant", entityIds: [], wholeOrganisation: true });
    const missing: string[] = [];
    for (const [kind, to, subjectType, subjectId, entityId] of CALLERS) {
      const r = await send({ kind, recipientPersonId: to, subjectType, subjectId, entityId, facts: { number: "DT-2026-121", tripName: "Lisbon", percent: 90 } });
      const row = (await w.db.pool.query<{ recipient: string; kind: string; d: string[] }>(
        `SELECT n.recipient_person_id AS recipient, n.kind, array_agg(d.channel || ' ' || d.state ORDER BY d.channel) AS d
           FROM notice n JOIN notice_delivery d ON d.notice_id = n.id WHERE n.id = $1 GROUP BY 1, 2`,
        [r.noticeId],
      )).rows[0];
      // A sent row on some channel, and no channel failed (an empty body once made the push fail for a caller with no amount).
      if (!r.created || row?.recipient !== to || row.kind !== kind || !row.d.some((x) => x.endsWith(" sent")) || row.d.some((x) => x.endsWith(" failed"))) missing.push(`${kind}: ${JSON.stringify(r)} ${JSON.stringify(row)}`);
    }
    expect(missing).toEqual([]);
    // ai_limit_alert is Company activity: a member gets nothing.
    expect(await send({ kind: "ai_limit_alert", recipientPersonId: PERSON.camille, subjectType: "ai_limit_alert", subjectId: SUBJECT.ai_limit_alert, entityId: null })).toEqual(NONE);
  });

  it("SVC-NOTICES-095 promise 3: an unsubscribe token with a forged mac, or Camille's mac on Marc's id, turns nothing off", async () => {
    const camille = sign(w.env.TRAMP_FILES_LINK_SECRET ?? "", "unsubscribe", [PERSON.camille, "approvals_bills", "email"]);
    const mac = camille.slice(camille.lastIndexOf(".") + 1);
    const swapped = `${PERSON.marc}.approvals_bills.email.${mac}`;
    const forged = `${PERSON.marc}.approvals_bills.email.${mac.slice(0, 5)}${mac[5] === "A" ? "B" : "A"}${mac.slice(6)}`;
    for (const token of [swapped, forged]) expect(codeOf(await w.call(null, "POST", `/v1/unsubscribe/${token}`, {})), token).toEqual([400, "invalid"]);
    expect((await w.db.pool.query(`SELECT count(*)::int AS n FROM notice_preference`)).rows[0]).toEqual({ n: 0 });
    const r = await send({ recipientPersonId: PERSON.marc, kind: "bill_to_approve", subjectType: "bill", subjectId: BILL });
    expect((await rows(r.noticeId))["email"]).toBe("sent marc@tramp-note.example");
  });

  it("SVC-NOTICES-096 sendTestNotice sends one test notice to the caller, on the one channel asked, and answers that channel's state", async () => {
    // A notice email goes to the area's own sink (channels/deliver.ts), never the service's mail port: the "no mail" half reads it.
    const noticeMails = () => sinkEmails().filter((m) => m.to === "camille@tramp-note.example").length;
    const mailsBefore = noticeMails();
    const before = await pushes();
    expect((await w.call("camille", "POST", "/v1/me/notice-preferences/test", { channel: "slack" })).body).toMatchObject({ channel: "slack", state: "sent" });
    expect(posted.map((m) => [m.target, m.kind])).toEqual([["U02CAMILLE", "test_notice"]]);
    expect((await w.call("camille", "POST", "/v1/me/notice-preferences/test", { channel: "teams" })).body).toMatchObject({ channel: "teams", state: "skipped_no_target" });
    expect(noticeMails(), "a Teams test sends no notice email (no email fallback for a test)").toBe(mailsBefore);
    expect(posted, "a Teams test does not post on Slack").toHaveLength(1);
    expect(await pushes()).toBe(before);
    const made = (await w.db.pool.query(`SELECT n.recipient_person_id AS "to", n.kind, d.channel FROM notice n JOIN notice_delivery d ON d.notice_id = n.id ORDER BY d.channel`)).rows;
    expect(made).toEqual([{ to: PERSON.camille, kind: "test_notice", channel: "slack" }, { to: PERSON.camille, kind: "test_notice", channel: "teams" }]);
  });

  it("SVC-NOTICES-097 listOutsideMessages answers inside the reader's scope: Camille (Aurore) sees the Aurore draft, Lea (Lumen) and Bob see nothing", async () => {
    await seedDraft("req_notelist00001");
    const list = (who: "camille" | "lea" | "bob") => w.call(who, "GET", `/v1/outside-messages?subjectType=movement&subjectId=${MOVEMENT}`);
    expect(((await list("camille")).body["messages"] as Array<{ id: string }>).map((m) => m.id)).toContain("req_notelist00001");
    expect((await list("lea")).body).toEqual({ messages: [] });
    expect((await list("bob")).body).toEqual({ messages: [] });
  });

  it("SVC-NOTICES-098 the delivery log keeps its reader's entity scope: Lea (Lumen), given the log by a custom role, sees Lumen's deliveries only, and her resend of an Aurore delivery is not found", async () => {
    // Version 1 gives every finance lead and accountant the whole organisation (person CHECK: role = 'member' OR
    // whole_organisation), so a log reader limited to one entity is a member a custom role (security-roles' policies) allows.
    off.push(
      registerRolePolicy({
        name: "test: Lea reads the delivery log",
        order: -1,
        decide: ({ session, action }) => (session.personId === PERSON.lea && (action === "manage_developer" || action === "manage_channels") ? "allow" : "abstain"),
      }),
    );
    const aurore = await send({ recipientPersonId: PERSON.marc, kind: "bill_reminder", subjectType: "bill", subjectId: BILL });
    const lumen = await send({ recipientPersonId: PERSON.lea, kind: "spend_limit_alert", subjectType: "none", subjectId: null, entityId: ENT.lumen });
    const log = await w.call("lea", "GET", "/v1/notice-deliveries");
    expect(log.status, JSON.stringify(log.body)).toBe(200);
    const ids = (log.body["deliveries"] as Array<{ noticeId: string }>).map((d) => d.noticeId);
    expect([ids.includes(lumen.noticeId), ids.includes(aurore.noticeId)]).toEqual([true, false]);
    const auroreDelivery = (await w.db.pool.query<{ id: string }>(`SELECT id FROM notice_delivery WHERE notice_id = $1 LIMIT 1`, [aurore.noticeId])).rows[0]?.id;
    expect((await w.call("lea", "POST", `/v1/notice-deliveries/${auroreDelivery}/resend`, {})).status).toBe(404);
    off.pop()?.();
  });

  it("SVC-NOTICES-099 a sender code past its 15 minutes is refused (invalid), even when right; a fresh code then verifies", async () => {
    const add = await w.call("camille", "POST", "/v1/me/sender-addresses", { email: "late@example.com" });
    const codeSent = async () => /code: ([A-Z2-9]{6})$/.exec((await w.ports.mail.sent()).filter((m) => m.to === "late@example.com").at(-1)?.subject ?? "")?.[1] ?? "";
    const code = await codeSent();
    // The code was written 16 minutes ago: its 15 minutes ended one minute before now.
    await w.db.pool.query(`UPDATE sender_address SET code_expires_at = $2::timestamptz - interval '1 minute' WHERE id = $1`, [add.body["id"], w.ports.clock.now()]);
    expect(codeOf(await w.call("camille", "POST", `/v1/me/sender-addresses/${add.body["id"]}/verify`, { code }))).toEqual([400, "invalid"]);
    expect((await w.db.pool.query(`SELECT verified_at FROM sender_address WHERE id = $1`, [add.body["id"]])).rows[0]).toEqual({ verified_at: null });
    await w.call("camille", "POST", "/v1/me/sender-addresses", { email: "late@example.com" });
    expect((await w.call("camille", "POST", `/v1/me/sender-addresses/${add.body["id"]}/verify`, { code: await codeSent() })).body).toMatchObject({ state: "verified" });
  });

  it("SVC-NOTICES-100 the kinds svc-expenses and svc-security-sign-in send are accepted and delivered to their person; sign_in_request goes even with all of Camille's security channels saved off", async () => {
    // As svc-expenses sends them (notices.ts): subject the expense, to its spender; expense_not_recognised to each finance lead.
    const EXPENSES: Array<[string, string, Record<string, unknown>]> = [
      ["expense_reminder", PERSON.camille, { missing: "receipt, memo" }],
      ["expense_receipt_received", PERSON.camille, { missing: "memo" }],
      ["expense_changes_requested", PERSON.camille, { reason: "The hotel bill is for two nights" }],
      ["expense_repayment_requested", PERSON.camille, { reason: "Personal purchase", amount: { cents: 4250, currency: "EUR" } }],
      ["expense_not_recognised", PERSON.marc, { notRecognised: true, note: "Not my card payment" }],
    ];
    const wrong: string[] = [];
    for (const [kind, to, facts] of EXPENSES) {
      const r = await send({ kind, recipientPersonId: to, subjectType: "expense", subjectId: SUBJECT.expense, entityId: ENT.aurore, facts });
      const row = (await w.db.pool.query<{ recipient: string; group: string; d: string[] }>(
        `SELECT n.recipient_person_id AS recipient, n."group", array_agg(d.channel || ' ' || d.state ORDER BY d.channel) AS d
           FROM notice n JOIN notice_delivery d ON d.notice_id = n.id WHERE n.id = $1 GROUP BY 1, 2`,
        [r.noticeId],
      )).rows[0];
      if (!r.created || row?.recipient !== to || row.group !== "personal" || !row.d.some((x) => x.endsWith(" sent")) || row.d.some((x) => x.endsWith(" failed"))) wrong.push(`${kind}: ${JSON.stringify(r)} ${JSON.stringify(row)}`);
    }
    expect(wrong).toEqual([]);

    // sign_in_request, as ask-phone.ts sends it: subject the sign-in approval, no entity. Camille's saved choices turn
    // every security channel off (rows the preference screen would refuse); a mandatory kind ignores them.
    for (const channel of ["push", "email", "slack", "teams", "google_chat"]) {
      await w.db.pool.query(
        `INSERT INTO notice_preference (id, organisation_id, person_id, "group", channel, "on", rhythm, updated_at) VALUES ($1, $2, $3, 'security', $4, false, 'immediate', now())`,
        [`npf_notesec${channel.replace("_", "")}`.slice(0, 24), ORG, PERSON.camille, channel],
      );
    }
    posted.length = 0;
    const s = await send({ kind: "sign_in_request", recipientPersonId: PERSON.camille, subjectType: "sign_in_approval", subjectId: SUBJECT.sign_in_approval, entityId: null, facts: { choices: [12, 47, 83] } });
    expect((await w.db.pool.query(`SELECT recipient_person_id AS "to", "group", mandatory FROM notice WHERE id = $1`, [s.noticeId])).rows[0]).toEqual({ to: PERSON.camille, group: "security", mandatory: true });
    expect(await rows(s.noticeId)).toMatchObject({ slack: "sent U02CAMILLE", email: "sent camille@tramp-note.example" });
    expect(posted.map((m) => [m.target, m.kind])).toEqual([["U02CAMILLE", "sign_in_request"]]);
  });

  it("SVC-NOTICES-101 promise 1 (5.12): a tap is bound to its draft and its subject: Camille's own fresh tap for another draft, or for another subject, sends nothing", async () => {
    const A = "req_notetapdraft1";
    await seedDraft(A);
    await seedDraft("req_notetapdraft2");
    await seedTap(PERSON.camille, "tap_camille_for_draft_two", "req_notetapdraft2");
    await seedTap(PERSON.camille, "tap_camille_other_subject", A, 15, { type: "bill", id: BILL });
    const before = (await w.ports.mail.sent()).filter((m) => m.to === SUPPLIER).length;
    for (const tapToken of ["tap_camille_for_draft_two", "tap_camille_other_subject"]) {
      expect(codeOf(await w.call("camille", "POST", "/v1/outside-messages", { outsideMessageId: A, tapToken })), tapToken).toEqual([403, "not_allowed"]);
    }
    expect((await w.ports.mail.sent()).filter((m) => m.to === SUPPLIER)).toHaveLength(before);
    expect(await draftState(A)).toEqual({ state: "draft", sent_by: null });
  });

  it("SVC-NOTICES-102 sendOutsideMessage, the mailbox fails: upstream_down, the draft goes back to draft and the tap is freed, so the same tap sends it once the mailbox answers", async () => {
    const C = "req_notemailfail1";
    await seedDraft(C);
    await seedTap(PERSON.camille, "tap_camille_mailbox_down", C);
    const mail = w.ports.mail;
    const realSend = mail.send.bind(mail);
    mail.send = async () => {
      throw new Error("mailbox_down");
    };
    let failed: { status: number; body: Record<string, unknown> };
    try {
      failed = await w.call("camille", "POST", "/v1/outside-messages", { outsideMessageId: C, tapToken: "tap_camille_mailbox_down" });
    } finally {
      mail.send = realSend;
    }
    expect((failed.body["error"] as { code?: string })?.code, JSON.stringify(failed.body)).toBe("upstream_down");
    expect([await draftState(C), await tapUsed("tap_camille_mailbox_down")]).toEqual([{ state: "draft", sent_by: null }, false]);
    const before = (await w.ports.mail.sent()).filter((m) => m.to === SUPPLIER).length;
    expect((await w.call("camille", "POST", "/v1/outside-messages", { outsideMessageId: C, tapToken: "tap_camille_mailbox_down" })).status).toBe(200);
    expect((await w.ports.mail.sent()).filter((m) => m.to === SUPPLIER)).toHaveLength(before + 1);
    expect(await draftState(C)).toEqual({ state: "sent", sent_by: PERSON.camille });
  });

  it("SVC-NOTICES-103 promise 1 (line 566): a developer key or an AI tool acting for Camille cannot send her draft, even with her fresh tap and a grant that allows every call", async () => {
    // A token authenticator as the developer and AI-tool parts register them, at its widest: its own check allows everything.
    off.push(
      registerTokenAuthenticator({
        name: "test: a key acting for Camille",
        matches: (token) => token.startsWith("notekey_"),
        authenticate: async ({ token }) => {
          const loaded = await loadSession(w.db, PERSON.camille);
          if (loaded === null) throw new Error("no session for Camille");
          return { ...loaded, actor: { type: token.includes("_ai_") ? "ai" : "developer_key", id: "note", tokenId: null, actsForId: PERSON.camille }, check: () => {} };
        },
      }),
    );
    const D = "req_notetokenrfs1";
    await seedDraft(D);
    await seedTap(PERSON.camille, "tap_camille_by_token_01", D);
    const before = (await w.ports.mail.sent()).filter((m) => m.to === SUPPLIER).length;
    for (const key of ["notekey_developer_0001", "notekey_ai_tool_00001"]) {
      expect(codeOf(await w.call({ token: key }, "POST", "/v1/outside-messages", { outsideMessageId: D, tapToken: "tap_camille_by_token_01" })), key).toEqual([403, "not_allowed"]);
    }
    expect([await draftState(D), await tapUsed("tap_camille_by_token_01")]).toEqual([{ state: "draft", sent_by: null }, false]);
    expect((await w.ports.mail.sent()).filter((m) => m.to === SUPPLIER)).toHaveLength(before);
    off.pop()?.();
    // Camille herself, in tramp, with the same tap: sent.
    expect((await w.call("camille", "POST", "/v1/outside-messages", { outsideMessageId: D, tapToken: "tap_camille_by_token_01" })).status).toBe(200);
  });
});
