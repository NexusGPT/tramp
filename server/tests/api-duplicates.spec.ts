/** api-duplicates on the REAL service over a throwaway Postgres (0001 + 0002 + `npm run seed`, 17 Nov 2026).
 * To do = the seed's copy of the contract's waiting query (`waitingOf`): GET /v1/todo belongs to api-entities. */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { type CoreDatabase, openDatabase, openSessionFor } from "../src/core/index.js";
import { buildPorts } from "../src/ports/build.js";
import { makeClock } from "../src/ports/clock.js";
import { readEnv } from "../src/ports/env.js";
import { waitingOf } from "../seed/check/numbers.js";
import { type LocalPostgres, postgresAvailable, startLocalPostgres } from "./fixtures/contract/local-postgres.js";

const SERVER = fileURLToPath(new URL("../", import.meta.url));
const EXAMPLE = JSON.parse(readFileSync(join(SERVER, "../contracts/examples/listDuplicates.aurore.json"), "utf8")) as { items: unknown[] };
const [LP, NH, AURORE] = ["dup_lp20261112", "dup_nh20261106", "ent_aurore01"];
const PEOPLE = { camille: "camille@centres-example.test", marc: "marc@centres-example.test", sofia: "sofia@centres-example.test", accountant: "accountant@fiduciaire-example.test", lotte: "lotte@verhaegen-example.test" };
type Who = keyof typeof PEOPLE;
let pgServer: LocalPostgres, db: CoreDatabase, app: FastifyInstance, client: pg.Client, filesDir: string;
const tokens: Partial<Record<Who, string>> = {};
async function call(method: "GET" | "POST", url: string, who: Who, body?: unknown) {
  const res = await app.inject({ method, url, headers: { authorization: `Bearer ${tokens[who] ?? "none"}` }, ...(body === undefined ? {} : { payload: body as object }) });
  const parsed = JSON.parse(res.body || "null") as Record<string, unknown>;
  return { status: res.statusCode, text: res.body, body: parsed, code: `${res.statusCode} ${(parsed.error as { code?: string } | undefined)?.code}` };
}
const decide = (id: string, who: Who, verdict: unknown) => call("POST", `/v1/duplicates/${id}/decision`, who, { verdict });
const list = async (query: string, who: Who) => (await call("GET", `/v1/duplicates${query}`, who)).body.items as Array<{ id: string; verdict: string | null; refundToAsk: boolean }>;
const rowOf = async (id: string) => (await db.pool.query("SELECT verdict, refund_to_ask, decided_by, to_char(decided_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS day FROM duplicate WHERE id = $1", [id])).rows[0] as Record<string, unknown>;
const events = async (id: string) => Number((await db.pool.query("SELECT count(*) FROM event_log WHERE action = 'decideDuplicate' AND record_id = $1", [id])).rows[0]?.count);
const camilleTodo = () => waitingOf(client, [AURORE], false, "2026-11-17");
const itemOfLp = async () => (await db.pool.query("SELECT state, to_char(opened_on, 'YYYY-MM-DD') AS opened FROM open_item WHERE movement_id = 'mv_lp20261112'")).rows;
const undecideLp = () => db.pool.query("DELETE FROM open_item WHERE movement_id = 'mv_lp20261112'; UPDATE duplicate SET verdict = NULL, refund_to_ask = false, decided_by = NULL, decided_at = NULL WHERE id = 'dup_lp20261112'");
// With TRAMP_DATABASE_URL set, the run means to reach Postgres: this file then fails loudly instead of skipping in
// silence when it cannot start its own database (the review of svc-entities' tests, "Tests that skip silently").
if (process.env.TRAMP_DATABASE_URL !== undefined && !postgresAvailable()) {
  throw new Error("api-duplicates: TRAMP_DATABASE_URL is set, but no local Postgres (initdb, pg_ctl) is found to start this file's own database");
}
describe.skipIf(!postgresAvailable())("api-duplicates on a throwaway Postgres with the demo seed", () => {
  beforeAll(async () => {
    (pgServer = await startLocalPostgres()).createDatabase("dup");
    pgServer.migrate("dup"); // every migration: version 2 areas answer some version 1 calls
    filesDir = mkdtempSync(join(tmpdir(), "tramp-dup-files-"));
    const settings = { TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pgServer.url("dup"), TRAMP_DATABASE_SSL: "off", TRAMP_FILES_DIR: filesDir };
    const seeded = spawnSync("npm", ["run", "-s", "seed"], { cwd: SERVER, env: { ...process.env, ...settings, TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no" }, encoding: "utf8" });
    if (seeded.status !== 0) throw new Error(`npm run seed exit ${seeded.status}: ${seeded.stdout}${seeded.stderr}`);
    const env = readEnv(settings);
    db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
    client = new pg.Client({ connectionString: pgServer.url("dup") }).on("error", (e) => console.error("test client", e));
    await client.connect();
    for (const [who, email] of Object.entries(PEOPLE) as Array<[Who, string]>) tokens[who] = (await openSessionFor(db, makeClock(env), { email, name: who }))?.token;
    ({ app } = await buildApp({ env, ports: buildPorts(env) }));
  }, 240_000);
  afterAll(async () => {
    for (const close of [() => app?.close(), () => client?.end(), () => db?.close(), () => pgServer?.stop()]) await close();
    if (filesDir) rmSync(filesDir, { recursive: true, force: true });
  });
  beforeEach(() => undecideLp());
  it("DUP-001 Camille's open list is the seed's Lumiere Print pair (EUR 1,881.01 on 10 and 12 Nov), exactly the contract's example", async () => {
    const a = await call("GET", `/v1/duplicates?entityId=${AURORE}&open=true`, "camille");
    expect(`${a.status} ${a.text}`).toBe(`200 ${JSON.stringify(EXAMPLE)}`);
    expect((await call("GET", "/v1/duplicates?open=true", "camille")).body, "same answer without the entity chip").toEqual(EXAMPLE);
  });
  it("DUP-002 without open=true the decided pair is listed too, with its verdict and refund flag; oldest second payment first", async () => {
    expect((await list("", "camille")).map((d) => [d.id, d.verdict, d.refundToAsk])).toEqual([[NH, "double_payment", true], [LP, null, false]]);
    expect((await list("?open=false", "marc")).map((d) => d.id), "Marc (whole group) sees the same two").toEqual([NH, LP]);
    expect(await list("?entityId=ent_lumen001", "marc"), "Marc narrowed to Lumen: none").toEqual([]);
  });
  it("DUP-003 'two purchases' records the verdict once, no refund flag; To do stays at 6: the pair leaves, a document-missing item comes in", async () => {
    const before = await camilleTodo();
    expect([before.count, before.cents, before.byKind.paid_twice?.count]).toEqual([6, 770613, 1]);
    const a = await decide(LP, "camille", "two_purchases");
    expect([a.status, a.body.id, a.body.verdict, a.body.refundToAsk], a.text).toEqual([200, LP, "two_purchases", false]);
    expect(await rowOf(LP)).toEqual({ verdict: "two_purchases", refund_to_ask: false, decided_by: "per_camille1", day: "2026-11-17" });
    const after = await camilleTodo();
    expect([after.count, after.cents, after.byKind.paid_twice ?? null, after.byKind.document?.count]).toEqual([6, 770613, null, (before.byKind.document?.count ?? 0) + 1]);
    expect(await itemOfLp(), "a normal document-missing item for the 12 Nov payment").toEqual([{ state: "waiting", opened: "2026-11-17" }]);
    expect([await list("?open=true", "camille"), await events(LP)], "no open pair left; one event-log row").toEqual([[], 1]);
  });
  it("DUP-004 'double payment' keeps the refund-to-ask flag and also leaves To do", async () => {
    const a = await decide(LP, "camille", "double_payment");
    expect([a.status, a.body.verdict, a.body.refundToAsk], a.text).toEqual([200, "double_payment", true]);
    const listed = (await list("", "camille")).find((d) => d.id === LP);
    expect([(await rowOf(LP)).refund_to_ask, listed?.verdict, listed?.refundToAsk], "stored and listed").toEqual([true, "double_payment", true]);
    expect([await camilleTodo().then((t) => [t.count, t.byKind.paid_twice ?? null]), await itemOfLp()], "To do 6 to 5, no item").toEqual([[5, null], []]);
  });
  it("DUP-005 a second decision on the same pair answers conflict and changes nothing; two at once give one verdict", async () => {
    const eventsBefore = await events(LP);
    expect([(await decide(LP, "camille", "double_payment")).code, (await decide(LP, "marc", "two_purchases")).code]).toEqual(["200 undefined", "409 conflict"]);
    expect([await rowOf(LP), await itemOfLp()], "the refused 'two purchases' opens no item").toMatchObject([{ verdict: "double_payment", refund_to_ask: true, decided_by: "per_camille1" }, []]);
    expect(await events(LP), "the refused call writes no event row").toBe(eventsBefore + 1);
    await undecideLp();
    const race = await Promise.all([decide(LP, "camille", "two_purchases"), decide(LP, "marc", "double_payment")]);
    expect(race.map((r) => r.code).sort()).toEqual(["200 undefined", "409 conflict"]);
    const won = race.find((r) => r.status === 200)?.body.verdict;
    expect([(await rowOf(LP)).verdict, (await itemOfLp()).length], "the stored verdict is the 200 one; an item only for two purchases").toEqual([won, won === "two_purchases" ? 1 : 0]);
    expect((await decide(NH, "marc", "two_purchases")).code, "the seed's decided pair").toBe("409 conflict");
  });
  it("DUP-006 scope: another centre or organisation gets not_found (same body as a missing pair); the accountant may not decide", async () => {
    const [missing, sofia] = [await decide("dup_zz00000000ms", "sofia", "two_purchases"), await decide(LP, "sofia", "two_purchases")];
    expect(`${sofia.status} ${sofia.text}`, "Sofia (Lumen): the body of a missing pair").toBe(`404 ${missing.text}`);
    expect((await decide(LP, "lotte", "two_purchases")).text, "another organisation's finance lead").toBe(missing.text);
    expect((await call("GET", `/v1/duplicates?entityId=${AURORE}`, "sofia")).text, "Sofia filtering on Aurore").toBe(missing.text);
    expect([await list("", "sofia"), await list("", "lotte")], "Sofia (Lumen) and Bureau Verhaegen see no Aurore pair").toEqual([[], []]);
    expect((await decide(LP, "accountant", "two_purchases")).code).toBe("403 not_allowed");
    expect([(await list("", "accountant")).length, (await rowOf(LP)).verdict], "the accountant reads both; nothing was decided").toEqual([2, null]);
  });
  it("DUP-007 bad input is refused at the boundary: unknown verdict, extra key, wrong id prefix, bad open value", async () => {
    const answers = [await decide(LP, "camille", "refund"), await decide(LP, "camille", null), await call("POST", `/v1/duplicates/${LP}/decision`, "camille", { verdict: "two_purchases", refundToAsk: false }),
      await decide("mv_lp20261112", "camille", "two_purchases"), await call("GET", "/v1/duplicates?open=yes", "camille")];
    expect([...answers.map((a) => a.code), (await rowOf(LP)).verdict]).toEqual([...Array(5).fill("400 invalid"), null]);
  });
  it("DUP-008 the item and the verdict are one write: an item that cannot be written leaves the pair undecided; an existing item is kept", async () => {
    const eventsBefore = await events(LP);
    await db.pool.query("ALTER TABLE open_item ADD CONSTRAINT dup008_block CHECK (movement_id <> 'mv_lp20261112') NOT VALID");
    const failed = await decide(LP, "camille", "two_purchases").finally(() => db.pool.query("ALTER TABLE open_item DROP CONSTRAINT dup008_block"));
    expect([failed.status, (await rowOf(LP)).verdict, await itemOfLp(), await events(LP)], failed.text).toEqual([500, null, [], eventsBefore]);
    await db.pool.query("INSERT INTO open_item (id, entity_id, movement_id, state, opened_on) VALUES ('oi_dup008keep', 'ent_aurore01', 'mv_lp20261112', 'late', '2026-11-13')");
    expect([(await decide(LP, "camille", "two_purchases")).status, await itemOfLp()]).toEqual([200, [{ state: "late", opened: "2026-11-13" }]]);
  });
});
