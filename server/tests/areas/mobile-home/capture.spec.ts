import { describe, expect, it } from "vitest";
import type { Session } from "../../../src/ports/index.js";
import { createCapture, type CreateCaptureDeps, type CreateCaptureInput } from "../../../src/areas/mobile-home/usecases/create-capture.js";
import type { CaptureRecord, MatchCapture } from "../../../src/areas/mobile-home/ports.js";

/**
 * SPEC SOURCE: docs/spec/mobile-app.md APP-05, 5.1 (one capture per person and client capture id) and section 9
 * (rows 1 to 3, 6). The use case runs on in-memory ports here; the Postgres store has its own test
 * (capture-store-pg.spec.ts). Matching itself is expenses.md's EXP-02: the test's matcher stands in for it.
 */
const AURORE = "ent_aurore01", LUMEN = "ent_lumen001";
const ines: Session = { personId: "per_ines01", organisationId: "org_centres01", access: { role: "member", scope: { kind: "entities", entityIds: [AURORE] } }, loneMode: false, entityIds: [AURORE] };
const file = { fileName: "receipt.jpg", contentType: "image/jpeg", bytes: new Uint8Array([1, 2, 3]), sha256: "a".repeat(64) };
const input = (over: Partial<CreateCaptureInput> = {}): CreateCaptureInput => ({ clientCaptureId: "client-0001-a", source: "home_camera", takenAt: "2026-11-17T08:55:00+01:00", forPersonId: null, file, target: null, foundDetails: [], autoTaken: false, ...over });

function deps(match: MatchCapture["execute"], logs: string[] = []): CreateCaptureDeps & { rows: CaptureRecord[]; docs: string[] } {
  const rows: CaptureRecord[] = [];
  const docs: string[] = [];
  let n = 0;
  return {
    rows,
    docs,
    find: { execute: async (q) => rows.find((r) => r.personId === q.personId && r.clientCaptureId === q.clientCaptureId) ?? null },
    insert: { execute: async (c, d) => (rows.some((r) => r.personId === c.personId && r.clientCaptureId === c.clientCaptureId) ? "duplicate" : (rows.push(c), docs.push(`${d.id}@${d.entityId}`), "inserted")) },
    move: {
      execute: async (q) => {
        const i = rows.findIndex((r) => r.id === q.id && r.outcome === q.from);
        const old = rows[i];
        if (old === undefined) return false;
        rows[i] = { ...old, outcome: q.to, subjectType: q.subjectType, subjectId: q.subjectId, entityId: q.entityId ?? old.entityId };
        return true;
      },
    },
    fileKeyOf: (personId, client) => `captures/test/${personId}/${client}`,
    payment: { execute: async (q) => (q.subjectId === "mv_garage1017" && q.entityIds.includes(AURORE) ? { amountCents: 173140, supplierName: "Garage Nordique", date: "2026-10-17", reference: null, iban: null, entityId: AURORE } : null) },
    match: { execute: match },
    storeFile: async () => undefined,
    newCaptureId: () => `cap_test${String(++n).padStart(4, "0")}`,
    newDocumentId: () => `doc_test${String(n).padStart(4, "0")}`,
    now: "2026-11-17T09:01:12+01:00",
    today: "2026-11-17",
    log: (msg) => logs.push(msg),
  };
}
const carrefour: MatchCapture["execute"] = async () => ({ subjectType: "expense", subjectId: "exp_carrefour13", entityId: AURORE, supplier: "Carrefour Market", amountCents: 1840, date: "2026-11-13" });

describe("a capture from Home", () => {
  it("SVC-MOBILE-HOME-020 APP-05: a €18.40 Carrefour receipt shows \"Receipt matched\" to the 13 Nov card movement of €18.40", async () => {
    const a = await createCapture(ines, input(), deps(carrefour));
    expect([a.outcome, a.words, a.subjectType, a.subjectId]).toEqual(["matched", "Receipt matched", "expense", "exp_carrefour13"]);
    expect([a.lookingUntil, a.receivedAt]).toEqual(["2026-12-17", "2026-11-17T09:01:12+01:00"]);
  });

  it("SVC-MOBILE-HOME-021 high-risk 3: the same photo sent twice with one client capture id gives one capture", async () => {
    const d = deps(carrefour);
    const first = await createCapture(ines, input(), d);
    const again = await createCapture(ines, input(), d);
    expect(again.id).toBe(first.id);
    expect(d.rows).toHaveLength(1);
    expect(d.docs).toEqual(["doc_test0001@ent_aurore01"]);
  });

  it("SVC-MOBILE-HOME-022 high-risk 2: a match in another entity is refused; the answer keeps looking and names no supplier", async () => {
    const logs: string[] = [];
    const lumenBill: MatchCapture["execute"] = async () => ({ subjectType: "expense", subjectId: "exp_garage0001", entityId: LUMEN, supplier: "Garage Nordique", amountCents: 173140, date: "2026-10-17" });
    const a = await createCapture(ines, input(), deps(lumenBill, logs));
    expect([a.outcome, a.words, a.subjectId, a.entityId]).toEqual(["looking", "No matching expense yet. tramp keeps looking for 30 days.", null, null]);
    expect(JSON.stringify(a)).not.toMatch(/Garage|173140|LUMEN|lumen/i);
    expect(logs).toContain("capture.match_out_of_scope_refused");
  });

  it("SVC-MOBILE-HOME-023 high-risk 6: a forged amount the phone claims is dropped; a payment out of scope drops every detail", async () => {
    const amount = { detail: "amount" as const, value: "1.731,40", place: { x: 0, y: 0, width: 0.1, height: 0.1 }, via: "text" as const };
    const found = [amount];
    const forged = await createCapture(ines, input({ target: { subjectType: "movement", subjectId: "mv_garage1017" }, foundDetails: [{ ...amount, value: "1.731,39" }] }), deps(async () => null));
    expect([forged.foundCount, forged.wantedCount, forged.foundDetails]).toEqual([0, 3, []]);
    const outside = await createCapture(ines, input({ target: { subjectType: "movement", subjectId: "mv_lumen0001" }, foundDetails: found }), deps(async () => null));
    expect([outside.foundCount, outside.targetSubjectId]).toEqual([0, null]);
  });

  it("SVC-MOBILE-HOME-024 a capture for another person is refused until acts_for exists", async () => {
    await expect(createCapture(ines, input({ forPersonId: "per_lucas01" }), deps(carrefour))).rejects.toMatchObject({ code: "not_allowed" });
  });
});
