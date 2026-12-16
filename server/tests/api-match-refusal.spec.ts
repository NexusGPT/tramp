import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DocumentCheck, ReadValues } from "@tramp/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDatabase, openSessionFor } from "../src/core/index.js";
import type { CoreDatabase } from "../src/core/index.js";
import { buildPorts } from "../src/ports/build.js";
import { makeClock } from "../src/ports/clock.js";
import { readEnv } from "../src/ports/env.js";
import { postgresAvailable, startLocalPostgres } from "./fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "./fixtures/contract/local-postgres.js";

/**
 * SPEC SOURCE: review round 1 issue I5f2941 (critical): "Accept and match" stored a document matching 1 of 4 details
 * as the payment's proof. The rule (every detail must match; PRD movie 1 step 9): a differing supplier or total
 * is never accepted, at most ONE detail may differ, and the person names it (pure cases: domain-document-check-accept).
 * Here on the REAL service: buildApp with the real route files, a throwaway Postgres (0001 + 0002, demo seed, today
 * 2026-11-17). The reader is the real fake reader for the photo mockups/journeys/photo/images/inv-a.jpg (Garage
 * Nordique, EUR 1,731.40, GN-0937), and stated read values for test files whose bytes start `dc-fixture:`.
 */
const SERVER = fileURLToPath(new URL("../", import.meta.url));
const [CA, GN] = ["mv_ca20261029", "mv_gn20261017"];
const eur = (cents: number) => ({ cents, currency: "EUR" as const });
const FIX: Record<string, Partial<ReadValues>> = {
  "gn-other-supplier": { supplier: "Lumiere Print", total: eur(173140), date: "2026-10-15", reference: "GN-0937", invoiceNumber: "GN-0937" },
  "gn-total-one-cent": { supplier: "Garage Nordique", total: eur(173139), date: "2026-10-15", reference: "GN-0937", invoiceNumber: "GN-0937" },
  "gn-date-and-reference": { supplier: "Garage Nordique", total: eur(173140), date: "2026-06-01", reference: "GN-9999", invoiceNumber: "GN-9999" },
  "gn-date-only": { supplier: "Garage Nordique", total: eur(173140), date: "2026-06-01", reference: "GN-0937", invoiceNumber: "GN-0937" },
};
let pg: LocalPostgres;
let db: CoreDatabase;
let app: FastifyInstance;
let filesDir: string;
let camille = "";
async function call(method: "GET" | "POST", url: string, body?: object) {
  const res = await app.inject({ method, url, headers: { authorization: `Bearer ${camille}` }, ...(body === undefined ? {} : { payload: body }) });
  return { status: res.statusCode, text: res.body, body: JSON.parse(res.body || "null") as Record<string, unknown> };
}
const count = async (sql: string, v: unknown[]) => Number((await db.pool.query<{ n: string }>(sql, v)).rows[0]?.n);
const confirmedPairs = (mv: string) => count("SELECT count(*) AS n FROM pair WHERE movement_id = $1 AND state = 'confirmed'", [mv]);
const fixtureFile = (key: string) => ({ fileName: `${key}.jpg`, contentType: "image/jpeg", contentBase64: Buffer.from(`dc-fixture:${key}`).toString("base64") });
async function addThenAccept(mv: string, file: object, accept: DocumentCheck["differs"]) {
  const added = await call("POST", `/v1/movements/${mv}/documents`, { source: "photo", file });
  expect(added.status, added.text).toBe(201);
  const check = added.body.check as DocumentCheck;
  const documentId = (added.body.document as { id: string }).id;
  return { check, tap: await call("POST", `/v1/movements/${mv}/match`, { documentId, acceptDifferences: accept }) };
}
describe.skipIf(!postgresAvailable())("I5f2941 on the real service: POST /v1/movements/{id}/match refuses what may not be accepted", () => {
  beforeAll(async () => {
    pg = await startLocalPostgres();
    pg.createDatabase("doccheck");
    pg.migrate("doccheck"); // every migration: version 2 areas answer some version 1 calls
    filesDir = mkdtempSync(join(tmpdir(), "tramp-doccheck-files-"));
    const settings = { TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pg.url("doccheck"), TRAMP_DATABASE_SSL: "off", TRAMP_FILES_DIR: filesDir };
    const seeded = spawnSync("npx", ["tsx", "seed/index.ts"], { cwd: SERVER, env: { ...process.env, ...settings }, encoding: "utf8", timeout: 180_000 });
    if (seeded.status !== 0) throw new Error(`seed failed (${seeded.status}): ${seeded.stdout}${seeded.stderr}`);
    const env = readEnv(settings);
    db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
    camille = (await openSessionFor(db, makeClock(env), { email: "camille@centres-example.test", name: "camille" }))?.token ?? "";
    const real = buildPorts(env);
    const reader = {
      describe: () => real.reader.describe(),
      read: async (input: Parameters<typeof real.reader.read>[0]) => {
        const text = Buffer.from(input.bytes).toString("utf8");
        if (!text.startsWith("dc-fixture:")) return real.reader.read(input);
        const over = FIX[text.slice("dc-fixture:".length)];
        if (over === undefined) throw new Error(`no fixture for ${text}`);
        return { supplier: null, invoiceNumber: null, total: null, vat: null, date: null, dueOn: null, reference: null, iban: null, confidence: { supplier: 0.99, total: 0.99, date: 0.99, reference: 0.99 }, ...over };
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
  it("DOC-080 the review repro: Cabinet Alpha with the Garage Nordique photo (1 of 4 equal), Accept and match answers 400 invalid, writes no pair, the item stays open", async () => {
    const photo = { fileName: "inv-a.jpg", contentType: "image/jpeg", contentBase64: readFileSync(join(SERVER, "../mockups/journeys/photo/images/inv-a.jpg")).toString("base64") };
    const { check, tap } = await addThenAccept(CA, photo, ["supplier", "total", "reference"]);
    expect(check).toMatchObject({ verdict: "differs", equalCount: 1, differs: ["supplier", "total", "reference"] });
    expect(tap.status, tap.text).toBe(400);
    expect((tap.body.error as { code: string }).code).toBe("invalid");
    expect(await confirmedPairs(CA), "no pair written").toBe(0);
    expect(await count("SELECT count(*) AS n FROM open_item WHERE movement_id = $1 AND state <> 'closed'", [CA]), "the item stays open").toBe(1);
  });
  it("DOC-081 one differing supplier, accepted: 400 invalid, no pair", async () => {
    const { check, tap } = await addThenAccept(GN, fixtureFile("gn-other-supplier"), ["supplier"]);
    expect(check.differs).toEqual(["supplier"]);
    expect(tap.status, tap.text).toBe(400);
    expect(await confirmedPairs(GN)).toBe(0);
  });
  it("DOC-082 a total one cent off, accepted: 400 invalid, no pair", async () => {
    const { check, tap } = await addThenAccept(GN, fixtureFile("gn-total-one-cent"), ["total"]);
    expect(check.differs).toEqual(["total"]);
    expect(tap.status, tap.text).toBe(400);
    expect(await confirmedPairs(GN)).toBe(0);
  });
  it("DOC-083 date and reference both differ, both accepted: 400 invalid naming both, no pair", async () => {
    const { check, tap } = await addThenAccept(GN, fixtureFile("gn-date-and-reference"), ["date", "reference"]);
    expect(check.differs).toEqual(["date", "reference"]);
    expect(tap.status, tap.text).toBe(400);
    expect((tap.body.error as { fields: Array<{ problem: string }> }).fields.map((f) => f.problem.split(" ")[0])).toEqual(["date", "reference"]);
    expect(await confirmedPairs(GN)).toBe(0);
  });
  it("DOC-084 one differing date, accepted: ONE confirmed pair, its rule names the accepted detail", async () => {
    const { check, tap } = await addThenAccept(GN, fixtureFile("gn-date-only"), ["date"]);
    expect(check.differs).toEqual(["date"]);
    expect(tap.status, tap.text).toBe(200);
    expect((tap.body.pair as { rule: string }).rule).toBe("3 of 4 details match; accepted as document mistakes: date");
    expect(await confirmedPairs(GN)).toBe(1);
  });
  it("DOC-085 a proposed pair one cent off (C29 'uncertain'): confirm answers 400 invalid naming the total, the pair stays uncertain", async () => {
    const read = { supplier: "Studio Quartz", invoiceNumber: "SQ-1", total: eur(66750), vat: null, date: "2026-11-15", dueOn: null, reference: null, iban: null, confidence: { supplier: 0.99, total: 0.99, date: 0.99, reference: 0.99 } };
    await db.pool.query("INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, read, created_at) VALUES ('doc_sqcent01', 'ent_aurore01', 'k/sq.pdf', 'sq.pdf', 'application/pdf', 'mailbox', $1, now())", [read]);
    await db.pool.query("INSERT INTO pair (id, entity_id, movement_id, document_id, rule, state, created_at) VALUES ('pair_sqcent01', 'ent_aurore01', 'mv_sq20261116', 'doc_sqcent01', 'equal reference, amount differs within the limit', 'uncertain', now())");
    const tap = await call("POST", "/v1/pairs/pair_sqcent01/confirm");
    expect(tap.status, tap.text).toBe(400);
    expect(tap.body.error).toMatchObject({ code: "invalid", message: expect.stringContaining("total") });
    expect(await count("SELECT count(*) AS n FROM pair WHERE id = 'pair_sqcent01' AND state = 'uncertain'", [])).toBe(1);
    expect(await confirmedPairs("mv_sq20261116")).toBe(0);
  });
  it("DOC-086 control: the seed's proposed pair with an equal amount (Hendrickx Print) still confirms", async () => {
    const tap = await call("POST", "/v1/pairs/pair_hp20261102/confirm");
    expect(tap.status, tap.text).toBe(200);
    expect(await confirmedPairs("mv_hp20261102")).toBe(1);
  });
});
