import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase, type CoreDatabase } from "../../../src/core/index.js";
import type { AreaPorts } from "../../../src/ports/index.js";
import { loadAreaJobs } from "../../../src/jobs/index.js";
import { pgCaptureStore } from "../../../src/areas/mobile-home/adapters/capture-store-pg.js";
import { cardPromptsDue } from "../../../src/areas/mobile-home/adapters/card-prompts-pg.js";
import { promptCardPayments } from "../../../src/areas/mobile-home/usecases/prompt-card-payments.js";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, startRig, type Rig } from "../../high-risk/rig.js";

/**
 * SPEC SOURCE: docs/spec/mobile-app.md 5.1 (capture, unique per person and client capture id), APP-11 and section 7
 * (CARD_PROMPT_MAX_PER_MOVEMENT = 1). The capture adapter runs on migration 0003's real capture table.
 */
let rig: Rig;
let db: CoreDatabase;

beforeAll(async () => {
  rig = await startRig({ name: "mobilehomestore", seed: true });
  const opened = openDatabase({ TRAMP_DATABASE_URL: rig.dbUrl ?? undefined, TRAMP_DATABASE_SSL: undefined, TRAMP_DATABASE_CA: undefined } as Parameters<typeof openDatabase>[0], () => undefined);
  if (opened === null) throw new Error("the rig has no database: set TRAMP_DATABASE_URL");
  db = opened;
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await db?.close();
  await rig?.close();
}, RIG_TIMEOUT_MS);

const capture = (id: string) => ({
  id, organisationId: "org_demogroup", entityId: null, personId: "per_camille1", sentBy: "per_camille1", documentId: "doc_racetest01", fileKey: "captures/org_demogroup/race", clientCaptureId: "client-0001-a",
  source: "home_camera" as const, takenAt: "2026-11-17T07:55:00Z", receivedAt: "2026-11-17T08:01:12Z", outcome: "looking" as const, subjectType: null, subjectId: null,
  lookingUntil: "2026-12-17", targetSubjectType: null, targetSubjectId: null, foundDetails: [], wantedCount: 0, foundCount: 0, autoTaken: false, reader: "apple_on_device",
});

describe("the capture store on Postgres", () => {
  it("SVC-MOBILE-HOME-040 high-risk 3 on the real database: two simultaneous inserts of one client capture id leave one row", async () => {
    const store = pgCaptureStore(db);
    const doc = (id: string) => ({ id, entityId: "ent_aurore01", fileKey: "captures/org_demogroup/race", fileName: "r.jpg", contentType: "image/jpeg", source: "photo", personId: "per_camille1", at: "2026-11-17T08:01:12Z", sha256: "b".repeat(64) });
    const results = await Promise.all([store.insert.execute({ ...capture("cap_race000001"), documentId: "doc_racetest01" }, doc("doc_racetest01")), store.insert.execute({ ...capture("cap_race000002"), documentId: "doc_racetest02" }, doc("doc_racetest02"))]);
    expect(results.sort()).toEqual(["duplicate", "inserted"]);
    expect(rig.sql("SELECT count(*) FROM capture")[0]?.[0]).toBe("1");
    expect(rig.sql("SELECT count(*) FROM document WHERE id IN ('doc_racetest01', 'doc_racetest02')")[0]?.[0], "the loser writes no document").toBe("1");
    const back = await store.find.execute({ personId: "per_camille1", clientCaptureId: "client-0001-a" });
    expect(back).toMatchObject({ outcome: "looking", lookingUntil: "2026-12-17", takenAt: "2026-11-17T07:55:00Z", foundDetails: [] });
  }, TEST_TIMEOUT_MS);
});

describe("the card-payment prompt (APP-11)", () => {
  it("SVC-MOBILE-HOME-041 APP-11: a card movement waiting on Inès sends one notice to Inès and none to Camille; a second run sends nothing", async () => {
    rig.sql(`INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, job_title, created_at) VALUES ('per_ines00001', 'org_demogroup', 'Inès Lambert', 'ines@centres-example.test', 'active', 'member', false, NULL, now())`);
    const [mv] = rig.sql(`SELECT id FROM movement WHERE entity_id = 'ent_aurore01' AND direction = 'out' AND date > DATE '2026-11-17' - 30 ORDER BY date DESC, id LIMIT 1`)[0] ?? [];
    expect(mv, "the seed holds an Aurore card payment of the last 30 days").toBeDefined();
    rig.sql(`INSERT INTO expense (id, organisation_id, entity_id, movement_id, spender_person_id, state, cleared_by_ai, changed_after_sync) SELECT 'exp_carrefour13', 'org_demogroup', m.entity_id, m.id, 'per_ines00001', 'to_complete', false, false FROM movement m WHERE m.id = '${mv}'`);
    const sent: Array<{ to: string; key: string }> = [];
    const notices: AreaPorts["notices"] = {
      send: async (n) => {
        const created = !sent.some((s) => s.key === n.dedupeKey);
        if (created) sent.push({ to: n.recipientPersonId, key: n.dedupeKey });
        return { noticeId: `ntc_${sent.length}`, created };
      },
    };
    const ours = () => sent.filter((s) => s.key === `card_prompt:${mv}`);
    const first = await promptCardPayments(await cardPromptsDue(db, { today: "2026-11-17", days: 30 }), notices, () => undefined);
    expect([first.failed, ours()]).toEqual([0, [{ to: "per_ines00001", key: `card_prompt:${mv}` }]]);
    const again = await promptCardPayments(await cardPromptsDue(db, { today: "2026-11-17", days: 30 }), notices, () => undefined);
    expect([again.sent, again.failed, ours()], "a second run sends nothing new").toEqual([0, 0, [{ to: "per_ines00001", key: `card_prompt:${mv}` }]]);
    expect(sent.some((s) => s.to === "per_camille1" && s.key === `card_prompt:${mv}`)).toBe(false);
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-042 the job runner finds mobile-home's card prompt by its folder", async () => {
    expect((await loadAreaJobs()).map((j) => [j.name, j.area])).toContainEqual(["mobile-home.card-prompts", "mobile-home"]);
  });
});
