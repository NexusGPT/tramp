/**
 * The shared fixture of the svc-notices tests: a throwaway Postgres migrated with the real 0001, 0002 and 0003 files,
 * one invented group (Centre Aurore, Centre Lumen), the real service (buildApp: real route files, real server-core)
 * and a session per person opened as sign-in opens it. Invented data only; every email is on an example domain.
 */
import { spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../../src/app.js";
import { ident, toRow, v2Tables } from "../../../src/db/schema-v2/map.js";
import { openDatabase, openSessionFor, type CoreDatabase } from "../../../src/core/index.js";
import { buildPorts } from "../../../src/ports/build.js";
import { makeClock } from "../../../src/ports/clock.js";
import { readEnv, type ServerEnv } from "../../../src/ports/env.js";
import type { Ports } from "../../../src/ports/index.js";
import { postgresAvailable, startLocalPostgres, type LocalPostgres } from "../../fixtures/contract/local-postgres.js";

export const ORG = "org_notegroup01";
/** Another organisation with its own person, entity and payment: nothing of it may reach the group (rule 7.11). */
export const OTHER = { org: "org_noteother01", ent: "ent_noteother01", bob: "per_notebob0001", movement: "mv_noteother0001" } as const;
export const ENT = { aurore: "ent_noteaurore1", lumen: "ent_notelumen01" } as const;
export const PERSON = { camille: "per_notecamille", marc: "per_notemarc001", lea: "per_notelea0001", ines: "per_noteines001", bob: "per_notebob0001" } as const;
export type Who = keyof typeof PERSON;
export const MOVEMENT = "mv_notegarage1017";
export const BILL = "bill_notedelvaux01";
export const PAY_BACK = "pb_noteines00001";
export const SLACK_CON = "con_noteslack001";
export const TEAMS_CON = "con_noteteams001";
/**
 * One row per subject table the calling parts name (their own subject types, read from their code on 16 Dec), so the
 * port finds each subject's organisation and entity: a subject its table does not hold is refused.
 */
export const SUBJECT = {
  pay_back: PAY_BACK, trip: "trp_notelisbon01", expense: "exp_noteaurore01", purchase_order: "pur_noteaurore01", export_run: "xrn_notegroup001",
  contract: "ctr_noteaurore01", reconciliation: "rcn_noteaurore01", cash_account: "cac_noteaurore01", budget_line: "bdl_noteaurore01",
  ai_spike: "aisp_notegroup01", ai_limit_alert: "aial_notegroup01", ai_briefing: "aibr_notegroup01", sign_in: "sgi_notecamille1",
  spend_limit: "lim_noteaurore01", comment: "cmt_noteaurore01", supplier_change: "sch_notedelvaux1", sign_in_approval: "sap_notecamille1",
} as const;

const SEED = `
INSERT INTO organisation (id, name, has_subsidiaries, created_at) VALUES ('${ORG}', 'Groupe Note', true, now());
INSERT INTO entity (id, organisation_id, name, created_at) VALUES ('${ENT.aurore}', '${ORG}', 'Centre Aurore', '2026-01-01'), ('${ENT.lumen}', '${ORG}', 'Centre Lumen', '2026-01-02');
INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES
  ('${PERSON.camille}', '${ORG}', 'Camille', 'camille@tramp-note.example', 'active', 'member', false, '2026-11-01T09:00:00+01:00'),
  ('${PERSON.marc}', '${ORG}', 'Marc', 'marc@tramp-note.example', 'active', 'finance_lead', true, '2026-11-01T09:00:00+01:00'),
  ('${PERSON.lea}', '${ORG}', 'Lea', 'lea@tramp-note.example', 'active', 'member', false, '2026-11-01T09:00:00+01:00'),
  ('${PERSON.ines}', '${ORG}', 'Ines', 'ines@tramp-note.example', 'active', 'member', false, '2026-11-01T09:00:00+01:00');
INSERT INTO organisation (id, name, has_subsidiaries, created_at) VALUES ('${OTHER.org}', 'Bureau Other', false, now());
INSERT INTO entity (id, organisation_id, name, created_at) VALUES ('${OTHER.ent}', '${OTHER.org}', 'Bureau Other', '2026-01-01');
INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES
  ('${OTHER.bob}', '${OTHER.org}', 'Bob', 'bob@tramp-other.example', 'active', 'finance_lead', true, '2026-11-01T09:00:00+01:00');
INSERT INTO device_registration (person_id, device_id, push_token, platform, environment, registered_at, updated_at) VALUES
  ('${OTHER.bob}', 'phone-bob', '${"c3".repeat(32)}', 'ios', 'sandbox', now(), now());
INSERT INTO person_entity (person_id, entity_id, organisation_id) VALUES ('${PERSON.camille}', '${ENT.aurore}', '${ORG}'), ('${PERSON.lea}', '${ENT.lumen}', '${ORG}'), ('${PERSON.ines}', '${ENT.aurore}', '${ORG}');
INSERT INTO device_registration (person_id, device_id, push_token, platform, environment, registered_at, updated_at) VALUES
  ('${PERSON.camille}', 'phone-camille', '${"a1".repeat(32)}', 'ios', 'sandbox', now(), now()),
  ('${PERSON.marc}', 'phone-marc', '${"b2".repeat(32)}', 'ios', 'sandbox', now(), now());
INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, amount_currency, counterparty, bank_id) VALUES
  ('${MOVEMENT}', '${ENT.aurore}', 'BE00000000000000', '2026-10-17', 'out', 173140, 'EUR', 'Garage Nordique', 'bank-note-1017');
UPDATE person SET slack_user_id = 'U02CAMILLE' WHERE id = '${PERSON.camille}';
UPDATE person SET slack_user_id = 'U01MARC', teams_user_id = 'a:marc-user', teams_conversation_id = 'a:marc-aurore' WHERE id = '${PERSON.marc}';
INSERT INTO connection (id, entity_id, organisation_id, kind, provider, state, label, workspace_id, workspace_name, teams_app_installed) VALUES
  ('${SLACK_CON}', NULL, '${ORG}', 'slack', 'slack', 'connected', 'Slack', 'T01AURORE', 'Aurore Group', NULL),
  ('${TEAMS_CON}', NULL, '${ORG}', 'teams', 'microsoft_teams', 'connected', 'Teams', 'tenant-aurore', 'Aurore Group', false);
INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, amount_currency, counterparty, bank_id) VALUES
  ('${OTHER.movement}', '${OTHER.ent}', 'BE00000000000001', '2026-10-20', 'out', 50000, 'EUR', 'Other Supplier', 'bank-other-1');
INSERT INTO open_item (id, entity_id, movement_id, state, opened_on) VALUES ('oi_notegarage1017', '${ENT.aurore}', '${MOVEMENT}', 'late', '2026-10-17');
INSERT INTO supplier (id, organisation_id, name, email_domains, known_ibans) VALUES ('sup_notedelvaux01', '${ORG}', 'Delvaux Transport', '{}', '{}');
INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, due_on, iban, file_key, source, stage, created_by, created_at) VALUES
  ('${BILL}', '${ENT.aurore}', 'sup_notedelvaux01', 'DT-2026-121', 163346, '2026-12-14', 'BE00000000000000', 'bills/note-delvaux.pdf', 'upload', 'to_approve', '${PERSON.camille}', '2026-11-10T09:00:00+01:00');`;

export interface NoticeWorld {
  pg: LocalPostgres | null;
  env: ServerEnv;
  db: CoreDatabase;
  app: FastifyInstance;
  ports: Ports;
  tokens: Record<Who, string>;
  /** A person by name, `null` for no session, or `{ token }` for a person a test added (addPerson). */
  call(who: Who | null | { token: string }, method: string, url: string, payload?: unknown, headers?: Record<string, string>): Promise<{ status: number; body: Record<string, unknown> }>;
  stop(): Promise<void>;
}

const SERVER = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * The database: with TRAMP_DATABASE_URL set (one throwaway server for every run, the lead's rule of 16 Dec), a scratch
 * database `<name>_<pid>` on it, dropped at stop; else a throwaway server of this file's own.
 */
function shared(name: string): { url: string; stop(): void } | null {
  const base = process.env["TRAMP_DATABASE_URL"];
  if (!base) return null;
  const db = `${name}_${process.pid}`;
  const admin = (sql: string) => {
    const r = spawnSync("psql", [base, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
  };
  admin(`DROP DATABASE IF EXISTS ${db}`);
  admin(`CREATE DATABASE ${db}`);
  const url = base.replace(/\/[^/?]*(\?.*)?$/, `/${db}$1`);
  return { url, stop: () => admin(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`) };
}

export async function startNoticeWorld(name: string): Promise<NoticeWorld> {
  const own = shared(name);
  const pg = own === null ? await startLocalPostgres() : null;
  if (pg) pg.createDatabase(name);
  const dbUrl = own?.url ?? pg?.url(name) ?? "";
  for (const f of ["0001_stores.sql", "0002_service_records.sql", "0003_v2_records.sql", "0004_v1_extensions.sql"]) {
    const r = spawnSync("psql", [dbUrl, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", join(SERVER, "migrations", f)], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`migration ${f} failed: ${r.stderr}`);
  }
  const env = readEnv({ TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: dbUrl, TRAMP_DATABASE_SSL: "off", TRAMP_FILES_LINK_SECRET: "n".repeat(40), TRAMP_PUBLIC_URL: "https://tramp.example" });
  const db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
  await db.pool.query(SEED);
  await seedSubjects(db);
  const tokens = {} as Record<Who, string>;
  for (const who of Object.keys(PERSON) as Who[]) {
    const s = await openSessionFor(db, makeClock(env), { email: who === "bob" ? "bob@tramp-other.example" : `${who}@tramp-note.example`, name: who });
    if (s === null) throw new Error(`no session for ${who}`);
    tokens[who] = s.token;
  }
  const ports = buildPorts(env);
  const { app } = await buildApp({ env, ports });
  const call: NoticeWorld["call"] = async (who, method, url, payload, headers) => {
    const auth = who === null ? {} : { authorization: `Bearer ${typeof who === "string" ? tokens[who] : who.token}` };
    const res = await app.inject({ method: method as "GET", url, headers: { ...auth, ...(headers ?? {}) }, ...(payload === undefined ? {} : { payload: payload as object }) });
    return { status: res.statusCode, body: (res.body ? JSON.parse(res.body) : {}) as Record<string, unknown> };
  };
  return {
    pg, env, db, app, ports, tokens, call,
    stop: async () => {
      await app.close();
      await db.close();
      own?.stop();
      pg?.stop();
    },
  };
}

/**
 * The subject rows of SUBJECT, each the contract's own invented example (contracts/examples/v2/<table>.json, the
 * one verify-v2.ts puts in) with this world's ids, organisation and Aurore entity. The examples point at people and
 * records of their own demo world, so foreign keys pause for this one transaction (session_replication_role, a
 * superuser right: the throwaway Postgres's owner has it); every CHECK still runs.
 */
async function seedSubjects(db: CoreDatabase): Promise<void> {
  const tables = new Map(v2Tables().map((t) => [t.name, t]));
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    for (const [name, id] of Object.entries(SUBJECT)) {
      const table = tables.get(name);
      if (!table) throw new Error(`no version 2 table ${name}`);
      const example = JSON.parse(readFileSync(join(SERVER, "..", "contracts", "examples", "v2", `${name}.json`), "utf8")) as Record<string, unknown>;
      const value: Record<string, unknown> = { ...example, id, organisationId: ORG };
      if ("entityId" in example) value["entityId"] = ENT.aurore;
      if ("personId" in example) value["personId"] = PERSON.camille;
      const row = toRow(table, value);
      const cols = Object.keys(row);
      await client.query(`INSERT INTO ${ident(name)} (${cols.map(ident).join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, cols.map((c) => row[c]));
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** A person a test needs beyond the seed (an accountant, a finance lead of one entity); returns their session token. */
export async function addPerson(
  w: NoticeWorld,
  p: { id: string; name: string; role: "member" | "finance_lead" | "accountant"; entityIds: string[]; wholeOrganisation?: boolean },
): Promise<{ token: string }> {
  const email = `${p.name.toLowerCase()}@tramp-note.example`;
  await w.db.pool.query(
    `INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES ($1, $2, $3, $4, 'active', $5, $6, '2026-11-01T09:00:00+01:00')`,
    [p.id, ORG, p.name, email, p.role, p.wholeOrganisation ?? false],
  );
  for (const e of p.entityIds) await w.db.pool.query(`INSERT INTO person_entity (person_id, entity_id, organisation_id) VALUES ($1, $2, $3)`, [p.id, e, ORG]);
  const s = await openSessionFor(w.db, makeClock(w.env), { email, name: p.name });
  if (s === null) throw new Error(`no session for ${p.name}`);
  return { token: s.token };
}

/**
 * Whether these tests can run: with TRAMP_DATABASE_URL set they always run (a missing Postgres tool must fail them,
 * never skip them); without it they need the tools of local-postgres.ts and say why they skip.
 */
export function canRun(): boolean {
  if (process.env["TRAMP_DATABASE_URL"]) return true;
  const ok = postgresAvailable();
  if (!ok) console.warn("svc-notices database tests SKIPPED: no TRAMP_DATABASE_URL and no initdb, pg_ctl, psql or openssl on the PATH");
  return ok;
}

/** Slack's v0 signature of a body at a time, as Slack computes it (the test's own copy of the algorithm). */
export function slackHeaders(secret: string, body: string, timestamp: number): Record<string, string> {
  const signature = `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex")}`;
  return { "x-slack-request-timestamp": String(timestamp), "x-slack-signature": signature, "content-type": "application/json" };
}
