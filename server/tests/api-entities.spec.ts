/**
 * api-entities (docs/lanes/api-entities.brief.md "Done when"): To do, one entity's summary and the group summary,
 * proven on the REAL service (buildApp: the real route files, the real server-core) over a throwaway Postgres this
 * file starts and stops, migrated with 0001 + 0002 and loaded with the REAL demo seed (`seed/index.ts`, today
 * 2026-11-17). The answers are compared with the contract's examples, whole (contracts/examples/*.json).
 *
 * Bar: Camille's To do = 6 items, €7,706.13, the four cards; Marc's Group = Aurore, Lumen, Cobalt with counts;
 * Camille's Group = her centre only; a one-entity company's Group = not shown; another entity or organisation =
 * the body of a record that does not exist; after journey 1's match, To do drops from 6 items to 5.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { EntitiesApi } from "@tramp/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { NOT_FOUND_MESSAGE, openDatabase, openSessionFor } from "../src/core/index.js";
import type { CoreDatabase } from "../src/core/index.js";
import { buildPorts } from "../src/ports/build.js";
import { makeClock } from "../src/ports/clock.js";
import { readEnv } from "../src/ports/env.js";
import type { ServerEnv } from "../src/ports/env.js";
import { postgresAvailable, startLocalPostgres } from "./fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "./fixtures/contract/local-postgres.js";

const SERVER = fileURLToPath(new URL("../", import.meta.url));
const example = (name: string): unknown => JSON.parse(readFileSync(join(SERVER, "../contracts/examples", `${name}.json`), "utf8"));
const AURORE = "ent_aurore01";
const LUMEN = "ent_lumen001";
const MISSING_ENT = "ent_zz00000000ms";
const PEOPLE = {
  camille: "camille@centres-example.test", marc: "marc@centres-example.test", sofia: "sofia@centres-example.test",
  accountant: "accountant@fiduciaire-example.test", lotte: "lotte@verhaegen-example.test", ines: "ines@solo-example.test",
} as const;
type Who = keyof typeof PEOPLE;

let pg: LocalPostgres;
let env: ServerEnv;
let db: CoreDatabase;
let app: FastifyInstance;
let files: string;
const tokens = {} as Record<Who, string>;

async function get(who: Who | null, url: string) {
  const res = await app.inject({ method: "GET", url, headers: who ? { authorization: `Bearer ${tokens[who]}` } : {} });
  return { status: res.statusCode, text: res.body, body: JSON.parse(res.body || "null") as Record<string, unknown> };
}
const rows = async (text: string, values: unknown[] = []) => (await db.pool.query(text, values)).rows as Array<Record<string, unknown>>;

/** Out of scope answers exactly what a record that does not exist answers (docs/CONTRACT.md "## Errors"). */
async function expectSameAsMissing(who: Who, url: (id: string) => string, realId: string, label: string) {
  const real = await get(who, url(realId));
  const missing = await get(who, url(MISSING_ENT));
  expect(`${real.status} ${real.text}`, `${label}: out of scope`).toBe(`404 {"error":{"code":"not_found","message":"${NOT_FOUND_MESSAGE}"}}`);
  expect(real.text, `${label}: same body as a missing record`).toBe(missing.text);
}

// With TRAMP_DATABASE_URL set, the run means to reach Postgres: this file then fails loudly instead of skipping in
// silence when it cannot start its own database. It guards the first-company clause of the waiting summary
// (summarise-entity.ts), so it must be able to run (the second review of svc-entities' tests).
if (process.env.TRAMP_DATABASE_URL !== undefined && !postgresAvailable()) {
  throw new Error("api-entities: TRAMP_DATABASE_URL is set, but no local Postgres (initdb, pg_ctl) is found to start this file's own database");
}
describe.skipIf(!postgresAvailable())("api-entities on a throwaway Postgres with the demo seed", () => {
  beforeAll(async () => {
    pg = await startLocalPostgres();
    pg.createDatabase("entities");
    pg.migrate("entities"); // every migration: version 2 areas answer some version 1 calls
    files = mkdtempSync(join(tmpdir(), "tramp-ent-files-"));
    const settings = { TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pg.url("entities"), TRAMP_DATABASE_SSL: "off", TRAMP_FILES_DIR: files };
    const seeded = spawnSync("npx", ["tsx", "seed/index.ts"], { cwd: SERVER, env: { ...process.env, ...settings }, encoding: "utf8", timeout: 180_000 });
    if (seeded.status !== 0) throw new Error(`npm run seed failed (${seeded.status}): ${seeded.stdout}${seeded.stderr}`);
    env = readEnv(settings);
    db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
    for (const who of Object.keys(PEOPLE) as Who[]) {
      const s = await openSessionFor(db, makeClock(env), { email: PEOPLE[who], name: who });
      if (s === null) throw new Error(`no session for ${who}`);
      tokens[who] = s.token;
    }
    ({ app } = await buildApp({ env, ports: buildPorts(env) }));
  }, 240_000);
  afterAll(async () => {
    await app?.close();
    await db?.close();
    pg?.stop();
    if (files) rmSync(files, { recursive: true, force: true });
  });

  it("ENT-001 Camille's To do is the contract's example: 6 items, €7,706.13, the four cards, most urgent first", async () => {
    const a = await get("camille", "/v1/todo");
    expect(a.status, a.text).toBe(200);
    expect(a.body).toEqual(example("getTodo.camille"));
    const todo = EntitiesApi.TodoResponse.parse(a.body);
    expect([todo.waiting.count, todo.waiting.total.cents, todo.cards.map((c) => c.kind)]).toEqual([6, 770613, ["document", "bill", "paid_twice", "pair"]]);
  });

  it("ENT-002 Marc's Group is the contract's example: Aurore, Lumen, Cobalt with their counts, the top total the sum of the rows", async () => {
    const a = await get("marc", "/v1/group");
    expect(a.status, a.text).toBe(200);
    expect(a.body).toEqual(example("getGroup.marc"));
  });

  it("ENT-003 Camille asking for Group gets only her own centre, the same row as Marc's, and 100% of a total that is hers", async () => {
    const mine = EntitiesApi.GroupResponse.parse((await get("camille", "/v1/group")).body);
    const marc = EntitiesApi.GroupResponse.parse((await get("marc", "/v1/group")).body);
    if (!mine.shown || !marc.shown) throw new Error("Group must be shown in a three-centre organisation");
    expect(mine.entities.map((e) => e.entity.id)).toEqual([AURORE]);
    const marcAurore = marc.entities.find((e) => e.entity.id === AURORE);
    expect(mine.entities[0]).toEqual({ ...marcAurore, shareOfWaitingPercent: 100 });
    expect(mine.waiting).toEqual(marcAurore?.waiting);
  });

  it("ENT-004 a one-entity company's Group answers 'not shown': the one-person company and the team company", async () => {
    for (const who of ["ines", "lotte"] as const) {
      const a = await get(who, "/v1/group");
      expect(`${who} ${a.status} ${a.text}`).toBe(`${who} 200 ${JSON.stringify(example("getGroup.alone"))}`);
    }
  });

  it("ENT-005 an entity summary equals its Group row, and To do's waiting equals Group's Aurore row (shared number 1)", async () => {
    const marc = EntitiesApi.GroupResponse.parse((await get("marc", "/v1/group")).body);
    if (!marc.shown) throw new Error("not shown");
    for (const row of marc.entities) {
      const s = await get("marc", `/v1/entities/${row.entity.id}/summary`);
      const { shareOfWaitingPercent: _share, ...summary } = row;
      expect(s.body, row.entity.name).toEqual(summary);
    }
    const own = await get("camille", `/v1/entities/${AURORE}/summary?month=2026-11`);
    expect(own.status).toBe(200);
    const todo = EntitiesApi.TodoResponse.parse((await get("camille", "/v1/todo")).body);
    expect(todo.waiting).toEqual(EntitiesApi.EntitySummary.parse(own.body).waiting);
  });

  it("ENT-006 another centre or another organisation answers not_found, with the body of a centre that does not exist", async () => {
    await expectSameAsMissing("camille", (id) => `/v1/entities/${id}/summary`, LUMEN, "Camille, Lumen summary");
    await expectSameAsMissing("camille", (id) => `/v1/todo?entityId=${id}`, LUMEN, "Camille, To do filtered on Lumen");
    await expectSameAsMissing("lotte", (id) => `/v1/entities/${id}/summary`, AURORE, "another organisation, Aurore summary");
    await expectSameAsMissing("lotte", (id) => `/v1/todo?entityId=${id}`, AURORE, "another organisation, To do on Aurore");
    // Unfiltered lists of another organisation hold none of the group's rows.
    const other = EntitiesApi.TodoResponse.parse((await get("lotte", "/v1/todo")).body);
    expect(new Set([...other.entities.map((e) => e.id), ...other.items.map((i) => i.entity.id)])).toEqual(new Set(["ent_team00001"]));
    const sofia = EntitiesApi.TodoResponse.parse((await get("sofia", "/v1/todo")).body);
    expect(sofia.items.length, "control: Sofia has Lumen work").toBeGreaterThan(0);
    expect(new Set(sofia.items.map((i) => i.entity.id))).toEqual(new Set([LUMEN]));
  });

  it("ENT-007 To do is per person: Marc's chip on Aurore has no Delvaux bill (step 1 is not his), the accountant gets no bill", async () => {
    const marc = EntitiesApi.TodoResponse.parse((await get("marc", `/v1/todo?entityId=${AURORE}`)).body);
    expect(marc.entities.map((e) => e.id).sort(), "the chip narrows the items, not the list of chips").toEqual(["ent_aurore01", "ent_cobalt01", "ent_lumen001"]);
    expect(marc.items.every((i) => i.entity.id === AURORE)).toBe(true);
    expect(marc.items.filter((i) => i.kind === "bill")).toEqual([]);
    expect(marc.waiting.count).toBe(marc.items.length);
    const acc = EntitiesApi.TodoResponse.parse((await get("accountant", "/v1/todo")).body);
    expect(acc.items.filter((i) => i.kind === "bill")).toEqual([]);
    expect(acc.entities.length).toBe(3);
  });

  it("ENT-008 a month other than the current one changes the matched share only; reads write no event row", async () => {
    const events = await rows(`SELECT count(*)::int AS n FROM event_log`);
    const oct = EntitiesApi.GroupResponse.parse((await get("marc", "/v1/group?month=2026-10")).body);
    const nov = EntitiesApi.GroupResponse.parse((await get("marc", "/v1/group")).body);
    if (!oct.shown || !nov.shown) throw new Error("not shown");
    expect([oct.month, oct.entities[0]?.matched.month]).toEqual(["2026-10", "2026-10"]);
    expect(oct.waiting).toEqual(nov.waiting);
    expect((await get("marc", "/v1/group?month=2026-13")).status).toBe(400);
    expect((await get(null, "/v1/todo")).status).toBe(401);
    expect(await rows(`SELECT count(*)::int AS n FROM event_log`)).toEqual(events);
  });

  it("ENT-009 journey 1: after Garage Nordique is matched and closed, Camille's To do drops from 6 items to 5 (€5,974.73)", async () => {
    // The write of `POST /v1/movements/{id}/match` (api-movements, docs/CONTRACT.md "## Interpretations" 2): the photo,
    // one confirmed pair, the open item closed by the match. Run here as SQL: that route belongs to another lane.
    await db.pool.query(`BEGIN;
      INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, created_by, created_at)
        VALUES ('doc_entj1photo', '${AURORE}', '${AURORE}/doc_entj1photo/photo.jpg', 'photo.jpg', 'image/jpeg', 'photo', 'per_camille1', '2026-11-17T10:00:00+01:00');
      INSERT INTO pair (id, entity_id, movement_id, document_id, rule, state, confirmed_by, confirmed_at, created_at)
        VALUES ('pair_entj1photo', '${AURORE}', 'mv_gn20261017', 'doc_entj1photo', 'four details match', 'confirmed', 'per_camille1', '2026-11-17T10:00:00+01:00', '2026-11-17T10:00:00+01:00');
      UPDATE open_item SET state = 'closed', closed_at = '2026-11-17T10:00:00+01:00', closed_by = 'match' WHERE movement_id = 'mv_gn20261017';
      COMMIT;`);
    const a = await get("camille", "/v1/todo");
    expect(a.status, a.text).toBe(200);
    expect(a.body).toEqual(example("getTodo.camille-after-j1"));
  });

  // The demo seed holds no handed-over item, no candidate group and no expired link: ENT-010 to ENT-012 plant one each.
  it("ENT-010 a handed-over item leaves Camille's To do and shows in Marc's (finance lead), and stays in the Aurore row", async () => {
    const rowBefore = EntitiesApi.EntitySummary.parse((await get("marc", `/v1/entities/${AURORE}/summary`)).body).waiting;
    await db.pool.query(`UPDATE open_item SET state = 'handed_over', handed_over_on = '2026-11-17' WHERE id = 'oi_ca20261029'`);
    const camille = EntitiesApi.TodoResponse.parse((await get("camille", "/v1/todo")).body);
    expect(camille.items.some((i) => i.kind === "document" && i.movementId === "mv_ca20261029")).toBe(false);
    expect([camille.waiting.count, camille.waiting.total.cents]).toEqual([4, 597473 - 81743]);
    const marc = EntitiesApi.TodoResponse.parse((await get("marc", `/v1/todo?entityId=${AURORE}`)).body);
    const ca = marc.items.find((i) => i.kind === "document" && i.movementId === "mv_ca20261029");
    expect(ca).toMatchObject({ state: "handed_over", daysLeftBeforeHandOver: null, daysSincePayment: 19, supplier: { id: "sup_cabalpha1", name: "Cabinet Alpha" } });
    expect(EntitiesApi.EntitySummary.parse((await get("marc", `/v1/entities/${AURORE}/summary`)).body).waiting).toEqual({ ...rowBefore, lateCount: rowBefore.lateCount - 1 });
  });

  it("ENT-011 a group of two documents is ONE more candidate: the pair row is still counted once, with 2 candidates", async () => {
    const before = EntitiesApi.TodoResponse.parse((await get("camille", "/v1/todo")).body);
    const t = "'2026-11-17T09:00:00+01:00'";
    await db.pool.query(`INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, created_at) VALUES
        ('doc_zzgrp001', '${AURORE}', 'k/zz1', 'a.pdf', 'application/pdf', 'mailbox', ${t}), ('doc_zzgrp002', '${AURORE}', 'k/zz2', 'b.pdf', 'application/pdf', 'mailbox', ${t});
      INSERT INTO pair (id, entity_id, movement_id, document_id, rule, state, candidate_group, created_at) VALUES
        ('pair_zzgrp001', '${AURORE}', 'mv_hp20261102', 'doc_zzgrp001', 'two documents make the amount', 'uncertain', 'grp_zzgrp0001', ${t}),
        ('pair_zzgrp002', '${AURORE}', 'mv_hp20261102', 'doc_zzgrp002', 'two documents make the amount', 'uncertain', 'grp_zzgrp0001', ${t});`);
    const after = EntitiesApi.TodoResponse.parse((await get("camille", "/v1/todo")).body);
    expect(after.waiting).toEqual(before.waiting);
    const pair = after.items.filter((i) => i.kind === "pair");
    expect(pair).toEqual([{ ...before.items.find((i) => i.kind === "pair"), candidateCount: 2 }]);
  });

  it("ENT-012 the worst link of an entity is its alert: an expired mailbox outranks a bank link that ends soon", async () => {
    await db.pool.query(`UPDATE connection SET state = 'expired' WHERE id = 'con_lumenmail'`);
    const lumen = EntitiesApi.EntitySummary.parse((await get("marc", `/v1/entities/${LUMEN}/summary`)).body);
    expect(lumen.connectionAlert).toEqual({ kind: "mailbox", state: "expired", on: null });
    const cobalt = EntitiesApi.EntitySummary.parse((await get("marc", "/v1/entities/ent_cobalt01/summary")).body);
    expect(cobalt.connectionAlert, "Cobalt has no link: no alert (as drawn)").toBeNull();
  });
});
