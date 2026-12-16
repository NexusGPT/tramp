import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase, type CoreDatabase } from "../../../src/core/index.js";
import { registerAreaPort } from "../../../src/ports/index.js";
import { deleteLooseCapture } from "../../../src/areas/mobile-home/adapters/capture-store-pg.js";
import { jobs } from "../../../src/areas/mobile-home/jobs.js";
import { CAMILLE, MARC, RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, expectStatus, startRig, type Rig, type SignedIn } from "../../high-risk/rig.js";
import { body, cell, gate, holdLock, pause, sendCapture, sha256Of } from "./helpers.js";

/**
 * SPEC SOURCE: docs/spec/mobile-app.md 5.1 ("Read by: the person, their assistants, finance leads of the entity once
 * matched"; unique (person, client capture id)), 6.1 (the capture requests and their conflicts) and section 9 rows 1
 * to 3. The REAL service on its own scratch database with the demo seed; the other areas' ports are stand-ins
 * registered here and removed after each test.
 */
let rig: Rig;
let camille: SignedIn;
let marc: SignedIn;
let db: CoreDatabase;
const MATCHED_EXPENSE = "exp_capture0001";

beforeAll(async () => {
  rig = await startRig({ name: "mhcaptures", seed: true });
  [camille, marc] = [await rig.signIn(CAMILLE), await rig.signIn(MARC)];
  const opened = openDatabase({ TRAMP_DATABASE_URL: rig.dbUrl ?? undefined, TRAMP_DATABASE_SSL: undefined, TRAMP_DATABASE_CA: undefined } as Parameters<typeof openDatabase>[0], () => undefined);
  if (opened === null) throw new Error("the rig has no database: set TRAMP_DATABASE_URL");
  db = opened;
  const mv = cell(rig, `SELECT id FROM movement WHERE entity_id = 'ent_aurore01' AND direction = 'out' ORDER BY date DESC, id LIMIT 1`);
  rig.sql(`INSERT INTO expense (id, organisation_id, entity_id, movement_id, spender_person_id, state, cleared_by_ai, changed_after_sync) SELECT '${MATCHED_EXPENSE}', 'org_demogroup', m.entity_id, m.id, 'per_camille1', 'to_complete', false, false FROM movement m WHERE m.id = '${mv}'`);
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await db?.close();
  await rig?.close();
}, RIG_TIMEOUT_MS);

/** expenses.match stand-in: every receipt matches the one Aurore expense; payBacks: a draft. */
function withPorts(payBack: () => Promise<{ payBackId: string }> = async () => ({ payBackId: "pb_fromcapture1" })) {
  const offs = [
    registerAreaPort("expenses", { match: async () => ({ expenseId: MATCHED_EXPENSE, movementId: "mv_x" }) }),
    registerAreaPort("payBacks", { draftFromReceipt: payBack }),
  ];
  return () => offs.forEach((f) => f());
}
/** A capture that keeps looking: no match is offered for it. */
async function looseCapture(token: string, client: string): Promise<string> {
  const off = registerAreaPort("expenses", { match: async () => null });
  try {
    const a = await sendCapture(rig, token, client);
    expectStatus(a, 201, `createCapture ${client}`);
    return String(body(a).id);
  } finally {
    off();
  }
}
const outcomeOf = (id: string) => cell(rig, `SELECT outcome FROM capture WHERE id = '${id}'`);
const subjectOf = (id: string) => cell(rig, `SELECT coalesce(subject_id, '') FROM capture WHERE id = '${id}'`);
const DRAFTING = "a pay-back is still being drafted from this capture";

describe("captures on the served service", () => {
  it("SVC-MOBILE-HOME-050 high-risk 3: two simultaneous sends of one client capture id leave one capture AND one document", async () => {
    const off = withPorts();
    // both sends find no capture before either writes: they meet at a lock on the document table, then race
    const lock = await holdLock(rig, "LOCK TABLE document IN SHARE MODE");
    try {
      const sends = Promise.all([sendCapture(rig, camille.token, "client-race-01", "race"), sendCapture(rig, camille.token, "client-race-01", "race")]);
      await lock.meet(2);
      await lock.release();
      const [a, b] = await sends;
      expect([a.status, b.status]).toEqual([201, 201]);
      expect(body(a).id).toBe(body(b).id);
      expect(cell(rig, `SELECT count(*) FROM capture WHERE client_capture_id = 'client-race-01'`)).toBe("1");
      expect(cell(rig, `SELECT count(*) FROM document WHERE sha256 = '${sha256Of("race")}'`), "one document for one capture").toBe("1");
    } finally {
      await lock.release();
      off();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-051 the capture's document carries the sha256 of the bytes sent", async () => {
    const off = withPorts();
    try {
      const a = await sendCapture(rig, camille.token, "client-sha-01", "Carrefour 18,40");
      expectStatus(a, 201, "createCapture");
      expect(cell(rig, `SELECT d.sha256 FROM document d JOIN capture c ON c.document_id = d.id WHERE c.id = '${body(a).id}'`)).toBe(sha256Of("Carrefour 18,40"));
    } finally {
      off();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-052 without their port, send, retry and pay-back answer 501 naming it, and nothing is written or changed", async () => {
    const id = await looseCapture(camille.token, "client-noport-01");
    const [captures, documents] = [cell(rig, "SELECT count(*) FROM capture"), cell(rig, "SELECT count(*) FROM document")];
    const sent = await sendCapture(rig, camille.token, "client-noport-02");
    expect([sent.status, body(sent).error?.message]).toEqual([501, expect.stringMatching(/'expenses' port/)]);
    const retry = await rig.call("POST", `/v1/captures/${id}/retry`, { token: camille.token, body: {} });
    expect([retry.status, body(retry).error?.message]).toEqual([501, expect.stringMatching(/'expenses' port/)]);
    const payBack = await rig.call("POST", `/v1/captures/${id}/pay-back`, { token: camille.token, body: {} });
    expect([payBack.status, body(payBack).error?.message]).toEqual([501, expect.stringMatching(/'payBacks' port/)]);
    expect([cell(rig, "SELECT count(*) FROM capture"), cell(rig, "SELECT count(*) FROM document"), outcomeOf(id)]).toEqual([captures, documents, "looking"]);
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-053 two simultaneous pay-back taps draft exactly one pay-back", async () => {
    const id = await looseCapture(camille.token, "client-paytwice-01");
    let drafted = 0;
    const off = withPorts(async () => {
      drafted += 1;
      await pause(300);
      return { payBackId: `pb_twice00000${drafted}` };
    });
    try {
      const taps = await Promise.all([1, 2].map(() => rig.call("POST", `/v1/captures/${id}/pay-back`, { token: camille.token, body: {} })));
      expect(taps.map((t) => t.status).sort()).toEqual([200, 409]);
      expect(drafted, "the pay-back port is asked once").toBe(1);
      expect([outcomeOf(id), cell(rig, `SELECT subject_id FROM capture WHERE id = '${id}'`)]).toEqual(["pay_back_drafted", "pb_twice000001"]);
    } finally {
      off();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-054 two simultaneous undo taps: one answers 200, the other 409", async () => {
    const off = withPorts();
    try {
      const a = await sendCapture(rig, camille.token, "client-undotwice-01");
      expect(body(a).outcome).toBe("matched");
      // both taps read the capture as matched before either writes: they meet at a lock on the capture table
      const lock = await holdLock(rig, "LOCK TABLE capture IN SHARE MODE");
      try {
        const taps = Promise.all([1, 2].map(() => rig.call("POST", `/v1/captures/${body(a).id}/undo`, { token: camille.token, body: {} })));
        await lock.meet(2);
        await lock.release();
        expect((await taps).map((t) => t.status).sort()).toEqual([200, 409]);
        expect(outcomeOf(String(body(a).id))).toBe("looking");
      } finally {
        await lock.release();
      }
    } finally {
      off();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-055 a capture is changed only by its person: a finance lead, another person, company or organisation gets not_found", async () => {
    const looking = await looseCapture(camille.token, "client-owner-02");
    const marcs = await looseCapture(marc.token, "client-owner-03");
    const off = withPorts();
    try {
      const mine = await sendCapture(rig, camille.token, "client-owner-01");
      const matched = String(body(mine).id);
      // a capture of Lumen (Inès Dubois) and one of another organisation, written as their own parts would
      rig.sql(`INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, job_title, created_at) VALUES ('per_lumen00001', 'org_demogroup', 'Inès Dubois', 'ines.lumen@centres-example.test', 'active', 'member', false, NULL, now())`);
      const others: Array<[string, string, string, string]> = [["cap_lumenother1", "org_demogroup", "ent_lumen001", "per_lumen00001"], ["cap_otherorg001", "org_team00001", "ent_team00001", ""]];
      for (const [id, org, ent, per] of others) {
        const person = org === "org_demogroup" ? per : cell(rig, `SELECT id FROM person WHERE organisation_id = '${org}' ORDER BY id LIMIT 1`);
        rig.sql(`INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, created_by, created_at) VALUES ('doc_${id.slice(4)}', '${ent}', 'test/${id}', 'r.jpg', 'image/jpeg', 'photo', NULL, now())`);
        rig.sql(`INSERT INTO capture (id, organisation_id, entity_id, person_id, sent_by, document_id, client_capture_id, source, taken_at, received_at, outcome, looking_until, found_details, wanted_count, found_count, auto_taken, reader, file_key)
          VALUES ('${id}', '${org}', '${ent}', '${person}', '${person}', 'doc_${id.slice(4)}', '${id}', 'home_camera', now(), now(), 'looking', DATE '2026-12-17', '[]', 0, 0, false, 'apple_on_device', 'test/${id}')`);
      }
      const tries: Array<[SignedIn, string]> = [[marc, matched], [marc, looking], [camille, marcs], [camille, "cap_lumenother1"], [camille, "cap_otherorg001"], [marc, "cap_otherorg001"]];
      for (const [who, id] of tries) {
        for (const [method, path] of [["POST", "undo"], ["POST", "retry"], ["POST", "pay-back"], ["DELETE", ""]] as const) {
          const a = await rig.call(method, `/v1/captures/${id}${path ? `/${path}` : ""}`, { token: who.token, ...(method === "POST" ? { body: {} } : {}) });
          expect([a.status, body(a).error?.code], `${who === marc ? "Marc" : "Camille"} ${method} ${path || "delete"} on ${id}`).toEqual([404, "not_found"]);
        }
      }
      expect([outcomeOf(matched), outcomeOf(looking), outcomeOf(marcs)]).toEqual(["matched", "looking", "looking"]);
      const list = body(await rig.call("GET", "/v1/captures", { token: camille.token })).captures as Array<{ personId: string }>;
      expect([...new Set(list.map((c) => c.personId))]).toEqual(["per_camille1"]);
    } finally {
      off();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-056 deleting a capture keeps a document another record points at, and removes one nothing holds", async () => {
    const held = await looseCapture(camille.token, "client-delete-01");
    const loose = await looseCapture(camille.token, "client-delete-02");
    const heldDoc = cell(rig, `SELECT document_id FROM capture WHERE id = '${held}'`);
    const looseDoc = cell(rig, `SELECT document_id FROM capture WHERE id = '${loose}'`);
    rig.sql(`INSERT INTO vat_check (id, organisation_id, entity_id, document_id, country, rules, source) VALUES ('vck_deltest01', 'org_demogroup', 'ent_aurore01', '${heldDoc}', 'BE', '{}', 'rule')`);
    for (const id of [held, loose]) expectStatus(await rig.call("DELETE", `/v1/captures/${id}`, { token: camille.token }), 200, `deleteCapture ${id}`);
    expect(cell(rig, `SELECT count(*) FROM capture WHERE id IN ('${held}', '${loose}')`)).toBe("0");
    expect([cell(rig, `SELECT count(*) FROM document WHERE id = '${heldDoc}'`), cell(rig, `SELECT count(*) FROM vat_check WHERE id = 'vck_deltest01'`)]).toEqual(["1", "1"]);
    expect(cell(rig, `SELECT count(*) FROM document WHERE id = '${looseDoc}'`)).toBe("0");
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-057 undo of a drafted pay-back works while it is pending approval and is refused once approved (the pay_back states of 0003)", async () => {
    for (const [pb, state] of [["pb_undopend001", "pending"], ["pb_undoappr001", "approved"]]) {
      rig.sql(`INSERT INTO pay_back (id, organisation_id, entity_id, kind, state, payee_person_id, submitted_by, merchant, amount_cents, amount_currency, purchase_date, source)
        VALUES ('${pb}', 'org_demogroup', 'ent_aurore01', 'purchase', '${state}', 'per_camille1', 'per_camille1', 'Test shop', 1000, 'EUR', DATE '2026-11-10', 'photo')`);
    }
    const pending = await looseCapture(camille.token, "client-undopb-01");
    const approved = await looseCapture(camille.token, "client-undopb-02");
    const ids = ["pb_undopend001", "pb_undoappr001"];
    const off = withPorts(async () => ({ payBackId: ids.shift() ?? "pb_none000001" }));
    try {
      for (const id of [pending, approved]) expectStatus(await rig.call("POST", `/v1/captures/${id}/pay-back`, { token: camille.token, body: {} }), 200, `draft ${id}`);
      const a = await rig.call("POST", `/v1/captures/${pending}/undo`, { token: camille.token, body: {} });
      expect([a.status, body(a).outcome], "a pending pay-back is not approved yet").toEqual([200, "looking"]);
      const b = await rig.call("POST", `/v1/captures/${approved}/undo`, { token: camille.token, body: {} });
      expect([b.status, body(b).error?.code]).toEqual([409, "conflict"]);
    } finally {
      off();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-058 high-risk 2 on the served service: a match in another entity keeps the capture looking and names nothing of it", async () => {
    const mv = cell(rig, `SELECT id FROM movement WHERE entity_id = 'ent_lumen001' ORDER BY id LIMIT 1`);
    rig.sql(`INSERT INTO expense (id, organisation_id, entity_id, movement_id, spender_person_id, state, cleared_by_ai, changed_after_sync) SELECT 'exp_lumenleak01', 'org_demogroup', m.entity_id, m.id, 'per_marc0001', 'to_complete', false, false FROM movement m WHERE m.id = '${mv}'`);
    const off = registerAreaPort("expenses", { match: async () => ({ expenseId: "exp_lumenleak01", movementId: mv }) });
    try {
      const a = await sendCapture(rig, camille.token, "client-leak-01");
      expect([a.status, body(a).outcome, body(a).subjectId, body(a).entityId]).toEqual([201, "looking", null, null]);
      expect(a.text).not.toMatch(/lumen/i);
    } finally {
      off();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-059 an attached capture cannot be deleted: 409 'attached to an item', the capture and its document stay", async () => {
    const off = withPorts();
    try {
      const a = await sendCapture(rig, camille.token, "client-delattached-01");
      const id = String(body(a).id);
      expect([body(a).outcome, subjectOf(id)]).toEqual(["matched", MATCHED_EXPENSE]);
      const doc = cell(rig, `SELECT document_id FROM capture WHERE id = '${id}'`);
      const d = await rig.call("DELETE", `/v1/captures/${id}`, { token: camille.token });
      expect([d.status, body(d).error?.code, body(d).error?.message]).toEqual([409, "conflict", "the capture is attached to an item"]);
      expect([outcomeOf(id), cell(rig, `SELECT count(*) FROM document WHERE id = '${doc}'`)]).toEqual(["matched", "1"]);
    } finally {
      off();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-063 a retry of a matched capture answers 409 and asks the matcher nothing", async () => {
    const off = withPorts();
    let id: string;
    try {
      id = String(body(await sendCapture(rig, camille.token, "client-retrymatched-01")).id);
    } finally {
      off();
    }
    let asked = 0;
    const offCount = registerAreaPort("expenses", { match: async () => ((asked += 1), { expenseId: MATCHED_EXPENSE, movementId: "mv_x" }) });
    try {
      const r = await rig.call("POST", `/v1/captures/${id}/retry`, { token: camille.token, body: {} });
      expect([r.status, body(r).error?.message]).toEqual([409, "the capture is already matched"]);
      expect([asked, outcomeOf(id), subjectOf(id)]).toEqual([0, "matched", MATCHED_EXPENSE]);
    } finally {
      offCount();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-064 two retry taps: the second, sent while the first is inside the matcher, answers 409 and the matcher is asked once", async () => {
    const id = await looseCapture(camille.token, "client-retrytwice-01");
    const g = gate();
    let asked = 0;
    const off = registerAreaPort("expenses", {
      match: async () => {
        asked += 1;
        if (asked === 1) {
          g.enter();
          await g.wait;
        }
        return { expenseId: MATCHED_EXPENSE, movementId: "mv_x" };
      },
    });
    try {
      const first = rig.call("POST", `/v1/captures/${id}/retry`, { token: camille.token, body: {} });
      await g.entered;
      const second = await rig.call("POST", `/v1/captures/${id}/retry`, { token: camille.token, body: {} });
      g.open();
      const one = await first;
      expect([one.status, second.status, body(second).error?.code]).toEqual([200, 409, "conflict"]);
      expect([asked, outcomeOf(id)], "guard first: the matcher is asked once").toEqual([1, "matched"]);
    } finally {
      g.open();
      off();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-065 while a pay-back is drafted, undo, retry and delete answer 409 and the draft is linked; a capture changed meanwhile never gets a 200", async () => {
    const id = await looseCapture(camille.token, "client-drafting-01");
    const g = gate();
    const offPorts = withPorts(async () => {
      g.enter();
      await g.wait;
      return { payBackId: "pb_drafting0001" };
    });
    try {
      const tap = rig.call("POST", `/v1/captures/${id}/pay-back`, { token: camille.token, body: {} });
      await g.entered;
      for (const [method, path] of [["POST", "/undo"], ["POST", "/retry"], ["DELETE", ""]] as const) {
        const a = await rig.call(method, `/v1/captures/${id}${path}`, { token: camille.token, ...(method === "POST" ? { body: {} } : {}) });
        expect([a.status, body(a).error?.message], `${method} ${path || "delete"} during the draft`).toEqual([409, DRAFTING]);
      }
      g.open();
      const done = await tap;
      expect([done.status, body(done).payBackId, outcomeOf(id), subjectOf(id)], "the draft is linked to the capture").toEqual([200, "pb_drafting0001", "pay_back_drafted", "pb_drafting0001"]);
    } finally {
      g.open();
      offPorts();
    }
    // any other writer that moves the capture during the draft: the tap answers an error naming the pay-back, never 200
    const other = await looseCapture(camille.token, "client-drafting-02");
    const h = gate();
    const offAgain = withPorts(async () => {
      h.enter();
      await h.wait;
      return { payBackId: "pb_drafting0002" };
    });
    try {
      const tap = rig.call("POST", `/v1/captures/${other}/pay-back`, { token: camille.token, body: {} });
      await h.entered;
      rig.sql(`UPDATE capture SET outcome = 'looking' WHERE id = '${other}'`);
      h.open();
      const done = await tap;
      expect([done.status, body(done).error?.message]).toEqual([500, expect.stringMatching(/pb_drafting0002/)]);
    } finally {
      h.open();
      offAgain();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-066 a failed draft gives the capture back: it is looking again with no subject, and a later tap drafts it", async () => {
    const id = await looseCapture(camille.token, "client-giveback-01");
    const offDown = withPorts(async () => {
      throw new Error("the pay-backs part is down");
    });
    try {
      const a = await rig.call("POST", `/v1/captures/${id}/pay-back`, { token: camille.token, body: {} });
      expect(a.status, "the draft failed").not.toBe(200);
      expect([outcomeOf(id), subjectOf(id)], "given back").toEqual(["looking", ""]);
    } finally {
      offDown();
    }
    const offUp = withPorts(async () => ({ payBackId: "pb_giveback0001" }));
    try {
      const b = await rig.call("POST", `/v1/captures/${id}/pay-back`, { token: camille.token, body: {} });
      expect([b.status, outcomeOf(id), subjectOf(id)]).toEqual([200, "pay_back_drafted", "pb_giveback0001"]);
    } finally {
      offUp();
    }
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-067 the store's delete is guarded on its own: never an attached capture, never one a pay-back tap claimed after the read", async () => {
    const off = withPorts();
    let matched: string;
    try {
      matched = String(body(await sendCapture(rig, camille.token, "client-storedel-01")).id);
    } finally {
      off();
    }
    expect(await deleteLooseCapture(db, { id: matched, from: "matched" }), "an attached capture, read as it is").toBe(false);
    const claimed = await looseCapture(camille.token, "client-storedel-02");
    rig.sql(`UPDATE capture SET outcome = 'pay_back_drafted' WHERE id = '${claimed}'`);
    expect(await deleteLooseCapture(db, { id: claimed, from: "looking" }), "claimed after the delete read it as looking").toBe(false);
    expect(cell(rig, `SELECT count(*) FROM capture WHERE id IN ('${matched}', '${claimed}')`)).toBe("2");
  }, TEST_TIMEOUT_MS);

  it("SVC-MOBILE-HOME-068 a draft left behind by a stopped service is given back after 15 minutes, by the next tap or by the job; a younger one is not", async () => {
    // the claim records when the draft started and the outcome it left
    const held = await looseCapture(camille.token, "client-stale-00");
    const g = gate();
    const offHeld = withPorts(async () => {
      g.enter();
      await g.wait;
      return { payBackId: "pb_stalehold01" };
    });
    try {
      const tap = rig.call("POST", `/v1/captures/${held}/pay-back`, { token: camille.token, body: {} });
      await g.entered;
      // the capture has other event rows too (createCapture): read the claim's own row
      expect(rig.sql(`SELECT detail ->> 'from' FROM event_log WHERE record_id = '${held}' AND action = 'capture.pay_back_drafting'`), "the claim's row, with the outcome it left").toEqual([["looking"]]);
      g.open();
      expectStatus(await tap, 200, "the held draft");
    } finally {
      g.open();
      offHeld();
    }
    // what a stopped service leaves: drafting, no pay-back linked, its claim row `minutes` old
    const leftBehind = async (client: string, minutes: number) => {
      const id = await looseCapture(camille.token, client);
      rig.sql(`UPDATE capture SET outcome = 'pay_back_drafted' WHERE id = '${id}'`);
      rig.sql(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES ('evt_${id.slice(4)}', 'org_demogroup', 'per_camille1', 'capture.pay_back_drafting', '${id}', now() - interval '${minutes} minutes', '{"from": "looking"}')`);
      return id;
    };
    const old = await leftBehind("client-stale-01", 16);
    const young = await leftBehind("client-stale-02", 14);
    const off = withPorts(async () => ({ payBackId: "pb_staleagain1" }));
    try {
      const again = await rig.call("POST", `/v1/captures/${old}/pay-back`, { token: camille.token, body: {} });
      expect([again.status, outcomeOf(old), subjectOf(old)], "16 minutes: the next tap frees it and drafts again").toEqual([200, "pay_back_drafted", "pb_staleagain1"]);
      const wait = await rig.call("POST", `/v1/captures/${young}/undo`, { token: camille.token, body: {} });
      expect([wait.status, body(wait).error?.message, outcomeOf(young)], "14 minutes: still drafting").toEqual([409, DRAFTING, "pay_back_drafted"]);
    } finally {
      off();
    }
    // the job frees one nobody taps, and leaves the young one
    const quiet = await leftBehind("client-stale-03", 16);
    const job = jobs.find((j) => j.name === "mobile-home.release-stale-drafts");
    expect(job, "the job is registered").toBeDefined();
    await job?.run({ db, ports: rig.ports, log: () => undefined } as never, { today: "2026-11-17", now: new Date().toISOString() } as never);
    expect([outcomeOf(quiet), subjectOf(quiet), outcomeOf(young)]).toEqual(["looking", "", "pay_back_drafted"]);
  }, TEST_TIMEOUT_MS);
});
