/**
 * Lane api-movements (docs/lanes/api-movements.brief.md "Done when"): the movement routes on the REAL service
 * (buildApp, the real route files, the real server-core) over a throwaway Postgres this file starts and stops itself,
 * migrated with 0001 + 0002 and loaded with the demo seed (`seed/index.ts`, today 2026-11-17).
 * Ports are buildPorts(env)'s own (fake reader, disk files in a temporary folder), except the reader, which answers
 * the fixture photo `mockups/journeys/photo/images/inv-a.jpg` through the REAL fake reader (by its exact bytes) and a
 * few test files (bytes starting `mov-fixture:`) with stated read values. Expected values come from the contract's
 * examples and docs/JOURNEYS.md journey 1, never from the service's own answers.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReadValues } from "@tramp/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDatabase, openSessionFor } from "../src/core/index.js";
import type { CoreDatabase } from "../src/core/index.js";
import { buildPorts } from "../src/ports/build.js";
import { makeClock } from "../src/ports/clock.js";
import { readEnv } from "../src/ports/env.js";
import type { ServerEnv } from "../src/ports/env.js";
import { ApiFailure } from "../src/ports/http.js";
import { postgresAvailable, startLocalPostgres } from "./fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "./fixtures/contract/local-postgres.js";

const SERVER = fileURLToPath(new URL("../", import.meta.url));
const PHOTO = readFileSync(join(SERVER, "../mockups/journeys/photo/images/inv-a.jpg"));
const example = (name: string) => JSON.parse(readFileSync(join(SERVER, `../contracts/examples/${name}.json`), "utf8")) as Record<string, unknown>;
const GN = "mv_gn20261017";
const CA = "mv_ca20261029";
const SQ = "mv_sq20261116";
const HP = "mv_hp20261102";
const LUMEN = "ent_lumen001";

const values = (v: Partial<ReadValues>): ReadValues => ({
  supplier: null, invoiceNumber: null, total: null, vat: null, date: null, dueOn: null, reference: null, iban: null,
  confidence: { supplier: 0.99, total: 0.99, date: 0.99, reference: 0.99 }, ...v,
});
const eur = (cents: number) => ({ cents, currency: "EUR" as const });
const FIXTURES: Record<string, ReadValues | "down"> = {
  "gn-one-cent-less": values({ supplier: "Garage Nordique", invoiceNumber: "GN-0937", total: eur(173139), date: "2026-10-15", reference: "GN-0937" }),
  "ca-reference-differs": values({ supplier: "Cabinet Alpha", invoiceNumber: "INV-2291", total: eur(81743), date: "2026-10-28", reference: "INV-2291" }),
  "reader-down": "down",
};
const file = (key: string) => ({ fileName: `${key}.jpg`, contentType: "image/jpeg", contentBase64: Buffer.from(`mov-fixture:${key}`).toString("base64") });
const photo = { fileName: "inv-a.jpg", contentType: "image/jpeg", contentBase64: PHOTO.toString("base64") };

let pg: LocalPostgres;
let env: ServerEnv;
let db: CoreDatabase;
let app: FastifyInstance;
let filesDir: string;
const tokens: Record<string, string> = {};

async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await app.inject({ method: method as "GET", url, headers: { authorization: `Bearer ${tokens[who] ?? "none"}` }, ...(body === undefined ? {} : { payload: body as object }) });
  return { status: res.statusCode, text: res.body, body: JSON.parse(res.body || "null") as unknown };
}
/** A value inside a JSON answer by its dotted path (undefined when absent). */
const g = (v: unknown, path: string): unknown => path.split(".").reduce<unknown>((cur, k) => (cur !== null && typeof cur === "object" ? (cur as Record<string, unknown>)[k] : undefined), v);
const rows = async (text: string, v: unknown[] = []) => (await db.pool.query(text, v)).rows as Array<Record<string, unknown>>;
const one = async (text: string, v: unknown[] = []) => Number((await rows(text, v))[0]?.n);

describe.skipIf(!postgresAvailable())("api-movements on the demo seed", () => {
  beforeAll(async () => {
    pg = await startLocalPostgres();
    pg.createDatabase("movements");
    pg.migrate("movements"); // every migration: version 2 areas answer some version 1 calls
    filesDir = mkdtempSync(join(tmpdir(), "tramp-mov-files-"));
    const settings = { TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pg.url("movements"), TRAMP_DATABASE_SSL: "off", TRAMP_FILES_DIR: filesDir };
    const seeded = spawnSync("npx", ["tsx", "seed/index.ts"], { cwd: SERVER, env: { ...process.env, ...settings }, encoding: "utf8", timeout: 180_000 });
    if (seeded.status !== 0) throw new Error(`seed failed (${seeded.status}): ${seeded.stdout}${seeded.stderr}`);
    env = readEnv(settings);
    db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
    for (const who of ["camille", "marc", "sofia"]) {
      const s = await openSessionFor(db, makeClock(env), { email: `${who}@centres-example.test`, name: who });
      if (s === null) throw new Error(`no session for ${who}`);
      tokens[who] = s.token;
    }
    const real = buildPorts(env);
    const reader = {
      describe: () => real.reader.describe(),
      read: async (input: Parameters<typeof real.reader.read>[0]) => {
        const text = Buffer.from(input.bytes).toString("utf8");
        if (!text.startsWith("mov-fixture:")) return real.reader.read(input);
        const fixture = FIXTURES[text.slice("mov-fixture:".length)];
        if (fixture === undefined) throw new Error(`no fixture for ${text}`);
        if (fixture === "down") throw new ApiFailure("upstream_down", "test reader: down");
        return fixture;
      },
    };
    ({ app } = await buildApp({ env, ports: { ...real, reader } }));
  }, 240_000);
  afterAll(async () => {
    await app?.close();
    await db?.close();
    pg?.stop();
    if (filesDir) rmSync(filesDir, { recursive: true, force: true });
  });

  it("MOV-001 the Garage Nordique payment reads as the contract's example (Payment): late, 31 days, Marc in 3 days, the expected sheet", async () => {
    const a = await call("camille", "GET", `/v1/movements/${GN}`);
    expect(a.status, a.text).toBe(200);
    const want = example("getMovement.garage-nordique");
    for (const key of Object.keys(want)) expect.soft(g(a.body, key), key).toEqual(want[key]);
    expect(g(a.body, "chase.handOverTo.name")).toBe("Marc Dumont-Vanderstraeten");
  });

  it("MOV-002 November of Aurore: the ring 60 of 64 (94), missing days = the unmatched payments, newest first, states", async () => {
    const a = await call("camille", "GET", "/v1/movements?month=2026-11");
    expect(a.status, a.text).toBe(200);
    expect(g(a.body, "matched")).toEqual((example("listMovements.aurore-november") as { matched: unknown }).matched);
    expect(g(a.body, "entity")).toEqual({ id: "ent_aurore01", name: "Centre Aurore" });
    const items = g(a.body, "items") as Array<{ movementId: string; date: string; state: string; direction: string; amount: { cents: number }; entity: { id: string } }>;
    expect(items.every((i) => i.entity.id === "ent_aurore01")).toBe(true);
    expect(items.map((i) => i.date)).toEqual([...items.map((i) => i.date)].sort().reverse());
    const byId = new Map(items.map((i) => [i.movementId, i]));
    expect.soft(byId.get(HP)?.state, "Hendrickx waits for its pair to be confirmed").toBe("uncertain");
    expect.soft(byId.get(SQ)?.state, "Studio Quartz paid 16 Nov, opened 16 Nov").toBe("waiting");
    expect.soft(byId.get("mv_lp20261110")?.state, "Lumiere 10 Nov, the first payment, sure pair").toBe("matched");
    expect.soft(byId.get("mv_lp20261112")?.state, "Lumiere 12 Nov, the undecided repeat").toBe("paid_twice");
    expect.soft(byId.get("mv_nh20261106")?.state, "Nettoyage Horizon's repeat, decided double payment").toBe("paid_twice");
    const bl = (g(a.body, "items") as Array<Record<string, unknown>>).find((i) => i.movementId === "mv_bl20261104");
    expect.soft(bl, "Brasserie 4 Nov matched by Camille's photo").toMatchObject({ state: "matched", matchSource: "photo", matchedBy: { name: "Camille Lefèvre", initials: "CL" } });
    const missing = items.filter((i) => i.direction === "out" && !["matched", "no_document_needed"].includes(i.state));
    expect(missing.length, "missing = total − matched").toBe(64 - 60);
    const days = g(a.body, "missingDays") as Array<{ date: string; total: { cents: number } }>;
    expect(days.map((d) => d.date)).toEqual([...new Set(missing.map((m) => m.date))].sort());
    expect(days.reduce((s, d) => s + d.total.cents, 0)).toBe(missing.reduce((s, m) => s + m.amount.cents, 0));
    const late = await call("camille", "GET", "/v1/movements?month=2026-10&state=late");
    expect((g(late.body, "items") as Array<{ state: string }>).every((i) => i.state === "late")).toBe(true);
    expect((g(late.body, "items") as Array<{ movementId: string }>).map((i) => i.movementId)).toEqual(expect.arrayContaining([GN, CA]));
  });

  it("MOV-003 a document 0.01 off answers 'differs' on the total and creates no pair; Match and close with it is refused and writes nothing", async () => {
    const pairs = () => one(`SELECT count(*) AS n FROM pair WHERE movement_id = $1`, [GN]);
    const off = await call("camille", "POST", `/v1/movements/${GN}/documents`, { source: "photo", file: file("gn-one-cent-less") });
    expect(off.status, off.text).toBe(201);
    expect(g(off.body, "check")).toEqual({ ...(example("addDocument.garage-nordique-one-cent-off") as { check: object }).check });
    expect(await pairs(), "the check wrote no pair").toBe(0);
    const tap = await call("camille", "POST", `/v1/movements/${GN}/match`, { documentId: g(off.body, "document.id"), acceptDifferences: [] });
    expect(tap.status, tap.text).toBe(400);
    expect(g(tap.body, "error.code")).toBe("invalid");
    expect(await pairs(), "no pair after the refused tap").toBe(0);
    expect(await one(`SELECT count(*) AS n FROM open_item WHERE movement_id = $1 AND state = 'late'`, [GN]), "the item stays late").toBe(1);
    const again = await call("camille", "GET", `/v1/movements/${GN}/documents/${g(off.body, "document.id")}`);
    expect(again.status, again.text).toBe(200);
    expect(g(again.body, "check")).toEqual(g(off.body, "check"));
  });

  it("MOV-004 journey 1: the fixture photo reads 4 of 4; Match and close writes ONE confirmed pair, closes the item, names the next item", async () => {
    const added = await call("camille", "POST", `/v1/movements/${GN}/documents`, { source: "photo", file: photo });
    expect(added.status, added.text).toBe(201);
    const want = example("addDocument.garage-nordique-match") as { check: object; document: Record<string, unknown> };
    expect(g(added.body, "check")).toEqual(want.check);
    expect(g(added.body, "check.equalCount")).toBe(4);
    const { id, file: link, ...doc } = g(added.body, "document") as Record<string, unknown>;
    const { id: _i, file: _f, ...wantDoc } = want.document;
    expect(doc).toEqual(wantDoc);
    expect(link).toMatchObject({ fileName: "inv-a.jpg", contentType: "image/jpeg" });
    expect(await one(`SELECT count(*) AS n FROM pair WHERE movement_id = $1`, [GN]), "adding writes no pair").toBe(0);
    expect(await rows(`SELECT source, created_by FROM document WHERE id = $1`, [id])).toEqual([{ source: "photo", created_by: "per_camille1" }]);

    const tap = await call("camille", "POST", `/v1/movements/${GN}/match`, { documentId: id, acceptDifferences: [] });
    expect(tap.status, tap.text).toBe(200);
    expect(g(tap.body, "pair")).toMatchObject({ movementId: GN, documentId: id, state: "confirmed", confirmedBy: "per_camille1", rule: "four details match", candidateGroup: null });
    expect(Object.keys(g(tap.body, "pair") as object)).toContain("candidateGroup");
    expect(g(tap.body, "openItem")).toMatchObject({ id: "oi_gn20261017", state: "closed", closedBy: "match" });
    expect(g(tap.body, "next")).toEqual((example("matchMovement.garage-nordique") as { next: unknown }).next);
    expect(await one(`SELECT count(*) AS n FROM pair WHERE movement_id = $1 AND state = 'confirmed' AND confirmed_by = 'per_camille1'`, [GN])).toBe(1);
    expect(await one(`SELECT count(*) AS n FROM pair WHERE movement_id = $1`, [GN])).toBe(1);
    expect(await one(`SELECT count(*) AS n FROM open_item WHERE movement_id = $1 AND state = 'closed'`, [GN])).toBe(1);

    const twice = await call("camille", "POST", `/v1/movements/${GN}/match`, { documentId: id, acceptDifferences: [] });
    expect(twice.status, "a second tap is a conflict").toBe(409);
    expect(await one(`SELECT count(*) AS n FROM pair WHERE movement_id = $1`, [GN]), "still one pair").toBe(1);
    const after = await call("camille", "GET", `/v1/movements/${GN}`);
    expect(after.body).toMatchObject({ state: "matched", chase: null, matchedDocument: { id } });
    const oct = await call("camille", "GET", "/v1/movements?month=2026-10");
    expect((g(oct.body, "items") as Array<Record<string, unknown>>).find((i) => i.movementId === GN)).toMatchObject({
      state: "matched", matchSource: "photo", matchedBy: { id: "per_camille1", initials: "CL" }, documentLabel: "Invoice GN-0937",
    });
  });

  it("MOV-005 Accept and match: a differing reference is refused until accepted, then recorded on the pair rule", async () => {
    const added = await call("camille", "POST", `/v1/movements/${CA}/documents`, { source: "photo", file: file("ca-reference-differs") });
    expect(added.status, added.text).toBe(201);
    expect(g(added.body, "check")).toMatchObject({ verdict: "differs", differs: ["reference"], equalCount: 3 });
    const documentId = g(added.body, "document.id") as string;
    const refused = await call("camille", "POST", `/v1/movements/${CA}/match`, { documentId, acceptDifferences: ["total"] });
    expect(refused.status, "accepting another detail does not cover the reference").toBe(400);
    const ok = await call("camille", "POST", `/v1/movements/${CA}/match`, { documentId, acceptDifferences: ["reference"] });
    expect(ok.status, ok.text).toBe(200);
    expect(g(ok.body, "pair.rule")).toBe("3 of 4 details match; accepted as document mistakes: reference");
    expect(g(ok.body, "next")).toMatchObject({ kind: "document", movementId: SQ, daysSincePayment: 1, daysLeftBeforeHandOver: 13 });
  });

  it("MOV-006 a reason waits for the finance lead: set, refused twice, rejected (back to waiting), set again, approved (closed)", async () => {
    const set = await call("camille", "PUT", `/v1/movements/${SQ}/reason`, { code: "lost", note: "receipt lost" });
    expect(set.status, set.text).toBe(200);
    expect(g(set.body, "openItem")).toMatchObject({ state: "reason_pending", reason: { code: "lost", note: "receipt lost", setBy: "per_camille1", decision: null } });
    expect((await call("camille", "PUT", `/v1/movements/${SQ}/reason`, { code: "other", note: null })).status, "a second reason while one waits").toBe(409);
    expect((await call("camille", "POST", `/v1/movements/${SQ}/reason/decision`, { decision: "approved" })).status, "a member does not decide").toBe(403);
    const no = await call("marc", "POST", `/v1/movements/${SQ}/reason/decision`, { decision: "rejected" });
    expect(no.status, no.text).toBe(200);
    expect(g(no.body, "openItem")).toMatchObject({ state: "waiting", reason: { decision: "rejected", decidedBy: "per_marc0001" }, closedAt: null });
    expect((await call("camille", "PUT", `/v1/movements/${SQ}/reason`, { code: "no_document_exists", note: null })).status).toBe(200);
    const yes = await call("marc", "POST", `/v1/movements/${SQ}/reason/decision`, { decision: "approved" });
    expect(g(yes.body, "openItem")).toMatchObject({ state: "closed", closedBy: "reason", reason: { code: "no_document_exists", decision: "approved" } });
    expect((await call("marc", "POST", `/v1/movements/${SQ}/reason/decision`, { decision: "approved" })).status, "nothing waits any more").toBe(409);
    expect((await call("camille", "GET", `/v1/movements/${SQ}`)).body).toMatchObject({ state: "no_document_needed", chase: null, reason: { decision: "approved" } });
  });

  it("MOV-007 reject then confirm: a whole candidate at once, the other candidates rejected, the item closed by the match", async () => {
    const rej = await call("camille", "POST", "/v1/pairs/pair_hp20261102/reject");
    expect(rej.status, rej.text).toBe(200);
    expect(g(rej.body, "pair")).toMatchObject({ state: "rejected", confirmedBy: "per_camille1", candidateGroup: null });
    expect(g(rej.body, "openItem")).toMatchObject({ movementId: HP, state: "waiting" });
    expect((await call("camille", "POST", "/v1/pairs/pair_hp20261102/reject")).status, "already rejected").toBe(409);
    expect((await call("camille", "GET", `/v1/movements/${HP}`)).body).toMatchObject({ state: "waiting", candidates: [] });
    // two candidates proposed again on Hendrickx (€975.32): a group of two documents that add up to it (€500.00 + €475.32), and one document alone
    // (since the merge of fix-v1-service, confirming a group whose totals do not add up to the payment is refused, so the group must add up)
    const readOf = (invoiceNumber: string, cents: number) => ({ supplier: "Hendrickx Print", invoiceNumber, total: eur(cents), vat: null, date: "2026-11-01", dueOn: null, reference: null, iban: null, confidence: { supplier: 0.99, total: 0.99, date: 0.99, reference: 0.99 } });
    await db.pool.query(`INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, read, created_at) VALUES
      ('doc_movgrp01a', 'ent_aurore01', 'k/hp-a.pdf', 'hp-a.pdf', 'application/pdf', 'mailbox', $1, now()), ('doc_movgrp01b', 'ent_aurore01', 'k/hp-b.pdf', 'hp-b.pdf', 'application/pdf', 'mailbox', $2, now())`,
      [readOf("HP-A", 50000), readOf("HP-B", 47532)]);
    await db.pool.query(`INSERT INTO pair (id, movement_id, document_id, rule, state, created_at, candidate_group) VALUES
      ('pair_movgrp000a', $1, 'doc_movgrp01a', 'group rule', 'uncertain', now(), 'grp_movtest01'), ('pair_movgrp000b', $1, 'doc_movgrp01b', 'group rule', 'uncertain', now(), 'grp_movtest01'),
      ('pair_movalone01', $1, 'doc_bl5512aur', 'alone rule', 'uncertain', now() + interval '1 second', NULL)`, [HP]);
    const detail = await call("camille", "GET", `/v1/movements/${HP}`);
    expect(g(detail.body, "state")).toBe("uncertain");
    expect((g(detail.body, "candidates") as Array<{ pairIds: string[] }>).map((c) => c.pairIds.sort())).toEqual([["pair_movgrp000a", "pair_movgrp000b"], ["pair_movalone01"]]);
    const ok = await call("camille", "POST", "/v1/pairs/pair_movgrp000b/confirm");
    expect(ok.status, ok.text).toBe(200);
    expect(g(ok.body, "openItem")).toMatchObject({ state: "closed", closedBy: "match" });
    const states = await rows(`SELECT id, state FROM pair WHERE movement_id = $1 ORDER BY id`, [HP]);
    expect(Object.fromEntries(states.map((s) => [s.id, s.state]))).toEqual({
      pair_hp20261102: "rejected", pair_movalone01: "rejected", pair_movgrp000a: "confirmed", pair_movgrp000b: "confirmed",
    });
    expect((await call("camille", "POST", "/v1/pairs/pair_movalone01/confirm")).status, "a decided candidate").toBe(409);
  });

  it("MOV-008 out of scope or not this payment's document = not found, the body of a missing record; nothing written", async () => {
    const lumenMv = String((await rows("SELECT id FROM movement WHERE entity_id = $1 ORDER BY date DESC LIMIT 1", [LUMEN]))[0]?.id);
    const docs = await one("SELECT count(*) AS n FROM document");
    for (const [method, path, body] of [
      ["GET", `/v1/movements/${lumenMv}`, undefined],
      ["POST", `/v1/movements/${lumenMv}/documents`, { source: "photo", file: photo }],
      ["PUT", `/v1/movements/${lumenMv}/reason`, { code: "lost", note: null }],
    ] as const) {
      const a = await call("camille", method, path, body);
      const missing = await call("camille", method, path.replace(lumenMv, "mv_zz00000000mv"), body);
      expect.soft(a.status, path).toBe(404);
      expect.soft(a.text, path).toBe(missing.text);
    }
    const lumenDoc = String((await rows("SELECT id FROM document WHERE entity_id = $1 LIMIT 1", [LUMEN]))[0]?.id);
    const asMarc = await call("marc", "GET", `/v1/movements/${CA}/documents/${lumenDoc}`);
    expect(asMarc.status, "a Lumen document is not the Aurore payment's document, even for Marc").toBe(404);
    expect((await call("marc", "POST", `/v1/movements/${CA}/match`, { documentId: lumenDoc, acceptDifferences: ["supplier", "total", "date", "reference"] })).status).toBe(404);
    expect(await one("SELECT count(*) AS n FROM document"), "no document written").toBe(docs);
  });

  it("MOV-009 a reader that is down answers upstream_down and writes nothing; a file that is not base64 is invalid", async () => {
    const docs = await one("SELECT count(*) AS n FROM document");
    const down = await call("marc", "POST", `/v1/movements/${CA}/documents`, { source: "upload", file: file("reader-down") });
    expect(down.status, down.text).toBe(502);
    expect(g(down.body, "error.code")).toBe("upstream_down");
    const bad = await call("marc", "POST", `/v1/movements/${CA}/documents`, { source: "upload", file: { ...photo, contentBase64: "not*base64!" } });
    expect(bad.status, bad.text).toBe(400);
    expect(g(bad.body, "error.fields")).toEqual([{ path: "file.contentBase64", problem: "not base64" }]);
    expect(await one("SELECT count(*) AS n FROM document"), "nothing written").toBe(docs);
  });
});
