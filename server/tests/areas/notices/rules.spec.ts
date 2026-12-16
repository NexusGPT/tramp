/**
 * svc-notices: the high-risk rows of notifications.md section 9 this part owns, and the served-routes check (every
 * route of the file v2-notices answers from this part: only the routes whose store has no table answer 501, each
 * naming its store). Ids SVC-NOTICES-020 to SVC-NOTICES-039.
 */
import { V2 } from "@tramp/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { areaPort } from "../../../src/ports/v2/index.js";
import { BILL, ENT, MOVEMENT, ORG, PERSON, startNoticeWorld, type NoticeWorld , canRun } from "./fixture.js";

let w: NoticeWorld;
const notices = async () => (await w.db.pool.query(`SELECT count(*)::int AS n FROM notice`)).rows[0] as { n: number };
const ofCamille = (o: Record<string, unknown> = {}) => ({ organisationId: ORG, entityId: ENT.aurore, recipientPersonId: PERSON.camille, kind: "document_missing", subjectType: "movement", subjectId: MOVEMENT, facts: { supplier: "Garage Nordique" }, dedupeKey: "document_missing:garage:2026-11-17", ...o });

describe.skipIf(!canRun())("svc-notices rules on a throwaway Postgres", () => {
  beforeAll(async () => {
    w = await startNoticeWorld("notices_rules");
  }, 180_000);
  afterAll(async () => {
    await w?.stop();
  });
  beforeEach(async () => {
    await w.db.pool.query(`DELETE FROM notice_delivery; DELETE FROM notice; DELETE FROM notice_preference;`);
  });

  it("SVC-NOTICES-020 a notice for Lea, whose scope is Lumen only, about Aurore's movement writes no notice and no delivery", async () => {
    const r = await areaPort("notices").send(ofCamille({ recipientPersonId: PERSON.lea }));
    expect(r).toEqual({ noticeId: "none", created: false });
    expect(await notices()).toEqual({ n: 0 });
  });

  it("SVC-NOTICES-021 a job run twice on 17 Nov leaves 1 notice and 1 push delivery for Garage Nordique", async () => {
    const before = (await w.ports.push.sent()).length;
    const a = await areaPort("notices").send(ofCamille());
    const b = await areaPort("notices").send(ofCamille());
    expect([a.created, b.created, a.noticeId === b.noticeId]).toEqual([true, false, true]);
    expect(await notices()).toEqual({ n: 1 });
    expect((await w.ports.push.sent()).length - before).toBe(1);
  });

  it("SVC-NOTICES-022 a mandatory notice cannot be turned off: security email off answers invalid", async () => {
    const r = await w.call("camille", "PUT", "/v1/me/notice-preferences", { preferences: [{ group: "security", channel: "email", on: false }] });
    expect([r.status, (r.body["error"] as { code: string }).code]).toEqual([400, "invalid"]);
  });

  it("SVC-NOTICES-023 an admin's PUT changes only their own rows; no request takes another person's id", async () => {
    expect((await w.call("marc", "PUT", "/v1/me/notice-preferences", { preferences: [{ group: "personal", channel: "push", on: false }] })).status).toBe(200);
    const smuggled = await w.call("marc", "PUT", "/v1/me/notice-preferences", { personId: PERSON.camille, preferences: [{ group: "personal", channel: "push", on: false }] });
    expect(smuggled.status).toBe(400);
    const rows = (await w.db.pool.query<{ person_id: string }>(`SELECT DISTINCT person_id FROM notice_preference`)).rows.map((x) => x.person_id);
    expect(rows).toEqual([PERSON.marc]);
  });

  it("SVC-NOTICES-024 an unknown kind is refused with invalid", async () => {
    await expect(areaPort("notices").send(ofCamille({ kind: "free_text_bulk" }))).rejects.toMatchObject({ code: "invalid" });
  });

  it("SVC-NOTICES-025 a second Remind on the same day answers conflict with the next allowed time", async () => {
    const first = await w.call("marc", "POST", "/v1/reminders", { kind: "missing_items", all: true });
    expect(first.status).toBe(200);
    expect(first.body["sent"]).toBeGreaterThan(0);
    const again = await w.call("marc", "POST", "/v1/reminders", { kind: "missing_items", all: true });
    expect(again.status).toBe(409);
    expect((again.body["error"] as { retryAfterSeconds?: number }).retryAfterSeconds).toBeGreaterThan(0);
  });

  it("SVC-NOTICES-026 the bell: GET /v1/notices answers the person's own notices only, and marking read files one event-log row", async () => {
    await areaPort("notices").send(ofCamille());
    await areaPort("notices").send(ofCamille({ recipientPersonId: PERSON.marc, kind: "bill_to_approve", subjectType: "bill", subjectId: BILL, dedupeKey: "bill:x" }));
    const mine = await w.call("camille", "GET", "/v1/notices");
    expect((mine.body["notices"] as unknown[]).length).toBe(1);
    const marcs = (await w.db.pool.query<{ id: string }>(`SELECT id FROM notice WHERE recipient_person_id = $1`, [PERSON.marc])).rows[0]?.id;
    expect((await w.call("camille", "POST", "/v1/notices/read", { noticeIds: [marcs] })).status, "another person's notice: not_found").toBe(404);
    const read = await w.call("camille", "POST", "/v1/notices/read", { all: true });
    expect(read.body["marked"]).toBe(1);
    expect((await w.db.pool.query(`SELECT count(*)::int AS n FROM event_log WHERE action = 'markNoticesRead'`)).rows[0]).toEqual({ n: 1 });
  });

  it("SVC-NOTICES-027 every route of v2-notices is served by this part: a 501 is only ever one of the two outside-message writes (NOTE-44, P2), saying why", async () => {
    const mine = V2.V2_ROUTES.filter((r) => r.file === "v2-notices");
    expect(mine.length).toBe(26);
    const answered: string[] = [];
    for (const r of mine) {
      const url = r.path.replace("{connectionId}", "con_noteabsent01").replace("{deliveryId}", "ndl_noteabsent01").replace("{senderAddressId}", "sad_noteabsent01")
        .replace("{confirmationId}", "pcf_noteabsent01").replace("{token}", "a.b");
      const res = await w.call("marc", r.method, url, r.method === "GET" || r.method === "DELETE" ? undefined : {});
      if (res.status === 501) answered.push(`${r.operationId}: ${JSON.stringify(res.body)}`);
    }
    // From the spec, never from the code: notifications.md section 3 gives NOTE-44 (outside messages) P2, and section 6
    // names its two writes draftOutsideMessage and sendOutsideMessage. Every other route of the file is P1 work or reads,
    // so a 501 elsewhere is a fault; building one of the two (sendOutsideMessage is built, SVC-NOTICES-080) is not.
    const SPEC_P2_WRITES = ["draftOutsideMessage", "sendOutsideMessage"];
    for (const a of answered) {
      expect(SPEC_P2_WRITES, a).toContain(a.split(":")[0]);
      expect(a).toContain("NOTE-44");
    }
  });
});
