/**
 * api-export (docs/lanes/api-export.brief.md "Done when"): the November export of Centre Aurore is one zip holding one
 * file per matched document and a CSV of 64 rows with state and document name; a member scoped to another entity gets
 * not_found. Proven on the REAL service (buildApp, the real route files and server-core) over a throwaway Postgres this
 * file starts, migrates with the real 0001 and 0002 files and loads with the real `npm run seed` (17 Nov 2026), its
 * files written to the same folder the service reads. People sign in with the seed's own `npm run session`.
 * The zip is read back with `unzip` (Info-ZIP), never with the writer's own code; states are checked against the
 * contract's shared number 2 query, run here independently of the use case.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { buildPorts } from "../src/ports/build.js";
import { readEnv } from "../src/ports/env.js";
import type { ServerEnv } from "../src/ports/env.js";
import { postgresAvailable, startLocalPostgres } from "./fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "./fixtures/contract/local-postgres.js";

const SERVER = fileURLToPath(new URL("../", import.meta.url));
const AURORE = "ent_aurore01";
const LUMEN = "ent_lumen001";
const COBALT = "ent_cobalt01";
const MISSING_ENTITY = "ent_zz00000000ms";
const NOV = "2026-11";

let pgServer: LocalPostgres;
let env: ServerEnv;
let app: FastifyInstance;
let sql: pg.Pool;
let work: string;
const tokens: Record<string, string> = {};

function script(args: string[], scriptEnv: NodeJS.ProcessEnv): string {
  const r = spawnSync("npm", ["run", "-s", ...args], { cwd: SERVER, env: scriptEnv, encoding: "utf8", timeout: 180_000 });
  if (r.status !== 0) throw new Error(`npm run ${args.join(" ")} exit ${r.status}: ${r.stdout}${r.stderr}`);
  return r.stdout;
}

async function call(path: string, who?: string) {
  const res = await app.inject({ method: "GET", url: path, headers: who ? { authorization: `Bearer ${tokens[who]}` } : {} });
  return { status: res.statusCode, text: res.body, raw: res.rawPayload, json: () => JSON.parse(res.body) as Record<string, unknown> };
}

interface Exported { documents: number; rows: number; names: string[]; csv: string[][]; csvText: string; zipFile: string; file(name: string): Buffer }

/** Asks the export as `who`, opens its signed link through the service's own /files route, reads the zip with unzip. */
async function exportOf(who: string, entityId: string, month: string): Promise<Exported> {
  const a = await call(`/v1/entities/${entityId}/exports/${month}`, who);
  expect(a.status, `export ${entityId} ${month} as ${who}: ${a.text.slice(0, 300)}`).toBe(200);
  const body = a.json() as { documents: number; rows: number; download: { url: string; fileName: string; contentType: string } };
  expect(body.download.contentType).toBe("application/zip");
  const link = new URL(body.download.url);
  const file = await call(`${link.pathname}${link.search}`);
  expect(file.status, `the signed link opens: ${file.text.slice(0, 200)}`).toBe(200);
  const zipFile = join(work, `${who}-${entityId}-${month}.zip`);
  writeFileSync(zipFile, file.raw);
  const tested = spawnSync("unzip", ["-t", zipFile], { encoding: "utf8" });
  expect(tested.status, `unzip -t: ${tested.stdout}${tested.stderr}`).toBe(0);
  const names = spawnSync("unzip", ["-Z1", zipFile], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  const unzipped = (name: string) => spawnSync("unzip", ["-p", zipFile, name], { maxBuffer: 64 * 1024 * 1024 }).stdout;
  const csvText = unzipped(`movements-${month}.csv`).toString("utf8");
  const csv = csvText.split("\r\n").filter(Boolean).map(parseCsvLine);
  return { documents: body.documents, rows: body.rows, names, csv, csvText, zipFile, file: unzipped };
}

/** RFC 4180 line reader for the test, semicolon-separated (quoted cells, doubled quotes). */
function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted && c === '"' && line[i + 1] === '"') (cur += '"'), i++;
    else if (c === '"') quoted = !quoted;
    else if (c === ";" && !quoted) cells.push(cur), (cur = "");
    else cur += c;
  }
  cells.push(cur);
  return cells;
}

describe.skipIf(!postgresAvailable())("api-export on a throwaway Postgres with the demo seed", () => {
  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "tramp-export-"));
    pgServer = await startLocalPostgres();
    pgServer.createDatabase("export");
    pgServer.migrate("export"); // every migration: version 2 areas answer some version 1 calls
    const settings = { TZ: "Europe/Brussels", TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pgServer.url("export"), TRAMP_DATABASE_SSL: "off", TRAMP_FILES_DIR: join(work, "files"), TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no" };
    const scriptEnv = { ...process.env, ...settings };
    script(["seed"], scriptEnv);
    for (const who of ["accountant", "marc", "camille", "sofia", "lotte"]) tokens[who] = script(["session", "--", who], scriptEnv).trim();
    env = readEnv(settings);
    sql = new pg.Pool({ connectionString: pgServer.url("export") });
    sql.on("error", (err) => console.error("test pool", err));
    ({ app } = await buildApp({ env, ports: buildPorts(env) }));
  }, 240_000);
  afterAll(async () => {
    await app?.close();
    await sql?.end();
    pgServer?.stop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  it("EXP-001 the accountant's November export of Centre Aurore: one zip, 57 matched documents, a CSV of 64 rows with state and document name", async () => {
    const e = await exportOf("accountant", AURORE, NOV);
    expect(e.rows).toBe(64);
    const [header, ...rows] = e.csv;
    expect(e.csvText.split("\r\n")[0]).toBe("date;counterparty;direction;amount;currency;state;reference;documents;movement_id");
    expect(header).toEqual(["date", "counterparty", "direction", "amount", "currency", "state", "reference", "documents", "movement_id"]);
    expect(rows.length).toBe(64);
    // the matched documents, counted from the stores (sure or confirmed pairs of November movements), not from the answer
    const docs = await sql.query<{ id: string; file_key: string; movement_id: string }>(
      `SELECT DISTINCT ON (d.id) d.id, d.file_key, p.movement_id FROM pair p JOIN document d ON d.id = p.document_id JOIN movement m ON m.id = p.movement_id
       WHERE p.entity_id = $1 AND p.state IN ('sure','confirmed') AND m.date >= '2026-11-01' AND m.date < '2026-12-01' ORDER BY d.id`, [AURORE]);
    expect(docs.rowCount).toBe(57);
    expect(e.documents).toBe(57);
    const docNames = e.names.filter((n) => n.startsWith("documents/"));
    expect(e.names.length).toBe(58);
    expect(docNames.length).toBe(57);
    // every file in the zip is named on exactly one CSV row, and its bytes are the stored document's bytes
    const named = rows.flatMap((r) => (r[7] ? r[7].split(", ") : []));
    expect([...named].sort()).toEqual([...docNames].sort());
    for (const d of docs.rows) {
      const row = rows.find((r) => r[8] === d.movement_id);
      expect(row, `the movement of ${d.id} is a CSV row`).toBeDefined();
      const inZip = row![7]!.split(", ").map((n) => e.file(n));
      expect(inZip.some((b) => b.equals(readFileSync(join(env.TRAMP_FILES_DIR ?? "", d.file_key)))), `bytes of ${d.id}`).toBe(true);
    }
  });

  it("EXP-002 each CSV state agrees with the contract's shared number 2 (60 of 64 matched) and names no other entity or month", async () => {
    const e = await exportOf("accountant", AURORE, NOV);
    const rows = e.csv.slice(1);
    const own = await sql.query<{ id: string; matched: boolean; in_out: string }>(
      `SELECT m.id, m.direction AS in_out, (EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = m.id AND p.state IN ('sure','confirmed'))
              OR EXISTS (SELECT 1 FROM open_item o WHERE o.movement_id = m.id AND o.state = 'closed')) AS matched
       FROM movement m WHERE m.entity_id = $1 AND m.date >= '2026-11-01' AND m.date < '2026-12-01'`, [AURORE]);
    expect(rows.map((r) => r[8]).sort()).toEqual(own.rows.map((r) => r.id).sort());
    const counts: Record<string, number> = {};
    for (const r of rows) counts[r[5]!] = (counts[r[5]!] ?? 0) + 1;
    // seed: 60 of 64 matched (3 closed by tramp's own reasons); Hendrickx Print 2 Nov waits on an uncertain pair (To do's
    // pair card, €975.32) and reads `uncertain`, not `waiting`; Lumiere Print 12 Nov and Nettoyage Horizon 6 Nov are paid twice
    expect(counts).toEqual({ matched: 57, no_document_needed: 3, waiting: 1, uncertain: 1, paid_twice: 2 });
    expect(rows.find((r) => r[8] === "mv_hp20261102")?.[5]).toBe("uncertain");
    for (const m of own.rows) {
      const state = rows.find((r) => r[8] === m.id)![5];
      expect(m.matched, `movement ${m.id} is ${state}`).toBe(state === "matched" || state === "no_document_needed");
    }
    const garage = rows.find((r) => r[1] === "Garage Nordique");
    expect(garage, "Garage Nordique paid 17 Oct is not a November row").toBeUndefined();
    expect(rows.every((r) => r[0]!.startsWith("2026-11-") && r[4] === "EUR" && /^\d+\.\d{2}$/.test(r[3]!))).toBe(true);
  });

  it("EXP-003 out of scope is not_found with the body of a missing entity: a member of Lumen, a finance lead of another organisation", async () => {
    for (const who of ["sofia", "lotte"]) {
      const real = await call(`/v1/entities/${AURORE}/exports/${NOV}`, who);
      const missing = await call(`/v1/entities/${MISSING_ENTITY}/exports/${NOV}`, who);
      expect(real.status, `${who}: ${real.text}`).toBe(404);
      expect(real.text).toBe(missing.text);
      expect(real.json()).toEqual({ error: { code: "not_found", message: "no such record" } });
    }
  });

  it("EXP-004 rights: a member of the entity is refused (export_month is not hers), the finance lead exports any entity", async () => {
    const camille = await call(`/v1/entities/${AURORE}/exports/${NOV}`, "camille");
    expect(camille.status, camille.text).toBe(403);
    expect((camille.json().error as { code: string }).code).toBe("not_allowed");
    const lumen = await exportOf("marc", LUMEN, NOV);
    expect(lumen.rows).toBe(60);
    const lumenIds = await sql.query<{ id: string }>(`SELECT id FROM movement WHERE entity_id = $1 AND date >= '2026-11-01' AND date < '2026-12-01'`, [LUMEN]);
    expect(lumen.csv.slice(1).map((r) => r[8]).sort()).toEqual(lumenIds.rows.map((r) => r.id).sort());
    expect((await call(`/v1/entities/${AURORE}/exports/2026-13`, "marc")).status).toBe(400);
    expect((await call(`/v1/entities/${AURORE}/exports/${NOV}`)).status).toBe(401);
  });

  it("EXP-005 semicolons separate the cells; only a cell a spreadsheet would run starts with a quote mark; an empty month is a header only", async () => {
    await sql.query(
      `INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, amount_currency, counterparty, reference, bank_id)
       VALUES ('mv_exptest0001', $1, 'BE00 0000 0000 0001', '2026-12-02', 'out', 1234, 'EUR', '=HYPERLINK("http://x.example","a")', 'ref; "quoted", 2', 'EXPTEST-1'),
              ('mv_exptest0002', $1, 'BE00 0000 0000 0001', '2026-12-03', 'out', 500, 'EUR', 'Plain Supplier, Ltd', '-42', 'EXPTEST-2')`, [AURORE]);
    const dec = await exportOf("accountant", AURORE, "2026-12");
    const row = dec.csv.find((r) => r[8] === "mv_exptest0001");
    expect(row?.[1]).toBe(`'=HYPERLINK("http://x.example","a")`);
    expect(row?.[6]).toBe('ref; "quoted", 2');
    expect(row?.[3]).toBe("12.34");
    expect(row?.[5]).toBe("waiting");
    const plain = dec.csv.find((r) => r[8] === "mv_exptest0002");
    expect(plain?.[1], "a cell no spreadsheet runs keeps its text, no quote mark").toBe("Plain Supplier, Ltd");
    expect(plain?.[6]).toBe("'-42");
    expect(dec.csvText).toContain(";Plain Supplier, Ltd;");
    const empty = await exportOf("accountant", AURORE, "2025-01");
    expect([empty.rows, empty.documents, empty.csv.length, empty.names.length]).toEqual([0, 0, 1, 1]);
  });

  it("EXP-006 a matched document whose stored file is gone: the zip holds the rest and the CSV marks that line 'file missing'", async () => {
    const before = await exportOf("accountant", COBALT, NOV);
    const gone = await sql.query<{ id: string; file_key: string; file_name: string; movement_id: string }>(
      `SELECT d.id, d.file_key, d.file_name, p.movement_id FROM pair p JOIN document d ON d.id = p.document_id JOIN movement m ON m.id = p.movement_id
       WHERE p.entity_id = $1 AND p.state IN ('sure','confirmed') AND m.date >= '2026-11-01' AND m.date < '2026-12-01' ORDER BY d.id LIMIT 1`, [COBALT]);
    const lost = gone.rows[0]!;
    unlinkSync(join(env.TRAMP_FILES_DIR ?? "", lost.file_key));
    const after = await exportOf("accountant", COBALT, NOV);
    expect(before.documents).toBeGreaterThan(1);
    expect(after.documents).toBe(before.documents - 1);
    expect(after.names.filter((n) => n.startsWith("documents/")).length).toBe(before.documents - 1);
    expect(after.rows).toBe(before.rows);
    const line = after.csv.find((r) => r[8] === lost.movement_id);
    expect(line?.[7]).toBe(`file missing (${lost.file_name})`);
    expect(after.csv.filter((r) => r[7]?.includes("file missing")).length, "only that line is marked").toBe(1);
  });
});
