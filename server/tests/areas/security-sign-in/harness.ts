/**
 * The REAL service (buildApp: real route files, real core hooks) over a throwaway Postgres migrated with the real
 * 0001 to 0004 files (the sign-in stores are real tables since 0003 and 0004). Google and Microsoft
 * are a local fake provider (an HTTP server on 127.0.0.1); notices go to a recording fake of the notices port.
 * Nothing leaves the machine.
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { oidcProvider } from "../../../src/adapters/sso/index.js";
import { buildApp } from "../../../src/app.js";
import { setSignInDeps } from "../../../src/areas/security-sign-in/deps.js";
import { openDatabase } from "../../../src/core/index.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import { buildPorts } from "../../../src/ports/build.js";
import { brusselsDateTime } from "../../../src/ports/clock.js";
import { readEnv } from "../../../src/ports/env.js";
import { registerAreaPort } from "../../../src/ports/v2/index.js";
import { startLocalPostgres } from "../../fixtures/contract/local-postgres.js";
import { fakeOAuthProvider } from "./oauth-provider.js";
import { externalPostgres } from "./pg.js";
import type { Pg } from "./pg.js";

const SERVER = fileURLToPath(new URL("../../../", import.meta.url));
export const D = "@tramp-sso.example";
export const MARC = `marc${D}`;
export const CAMILLE = `camille${D}`;
const SEED = `
INSERT INTO organisation (id, name, has_subsidiaries, entity_word_singular, entity_word_plural, created_at) VALUES
  ('org_ssogroup01', 'Groupe SSO', true, 'Centre', 'Centres', now());
INSERT INTO entity (id, organisation_id, name, created_at) VALUES ('ent_ssoaurore1', 'org_ssogroup01', 'Centre Aurore', '2026-01-01');
INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES
  ('per_ssomarc001', 'org_ssogroup01', 'Marc Dumont', '${MARC}', 'active', 'finance_lead', true, '2026-11-01T09:00:00+01:00'),
  ('per_ssocamille', 'org_ssogroup01', 'Camille Lefèvre', '${CAMILLE}', 'active', 'member', false, '2026-11-01T09:00:00+01:00');
INSERT INTO person_entity (person_id, entity_id, organisation_id) VALUES ('per_ssocamille', 'ent_ssoaurore1', 'org_ssogroup01');
INSERT INTO organisation (id, name, has_subsidiaries, entity_word_singular, entity_word_plural, created_at) VALUES
  ('org_ssoother01', 'Autre SSO', false, 'Company', 'Companies', now());
INSERT INTO entity (id, organisation_id, name, created_at) VALUES ('ent_ssoother01', 'org_ssoother01', 'Atelier Autre', '2026-01-01');
INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES
  ('per_ssobeatrix', 'org_ssoother01', 'Béatrix Autre', 'beatrix@other-sso.example', 'active', 'finance_lead', true, '2026-11-01T09:00:00+01:00');`;

export interface Rig {
  app: FastifyInstance;
  db: CoreDatabase;
  later(minutes: number): void;
  nowMs(): number;
  notices: Array<{ kind: string; recipientPersonId: string; facts: Record<string, unknown> }>;
  /** The fake DNS: TXT records by name (a name absent answers ENOTFOUND). */
  dns: Map<string, string[]>;
  ports: import("../../../src/ports/index.js").Ports;
  /** The fake provider answers this email for the next code it hands out. */
  providerSays(email: string): string;
  /** One request; `headers` adds request headers (the proxy's country and network, a User-Agent). */
  call(method: string, url: string, body?: unknown, token?: string, headers?: Record<string, string>): Promise<{ status: number; json: Record<string, unknown>; code: string | null; message: string }>;
  close(): Promise<void>;
}

/** `routesDir`: load only the route files of that folder (a test of the service without this part's routes). */
export async function startRig(dbName: string, opts: { routesDir?: string } = {}): Promise<Rig> {
  const pg: Pg = process.env["SECSIGNIN_PG"] ? externalPostgres(process.env["SECSIGNIN_PG"]) : await startLocalPostgres();
  pg.createDatabase(dbName);
  for (const f of ["migrations/0001_stores.sql", "migrations/0002_service_records.sql", "migrations/0003_v2_records.sql", "migrations/0004_v1_extensions.sql"]) {
    pg.psqlFile(dbName, join(SERVER, f));
  }
  const provider = await fakeOAuthProvider();
  const env = readEnv({ TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pg.url(dbName), TRAMP_DATABASE_SSL: "off", TRAMP_SENDER_LIVE: "no", TRAMP_PUBLIC_URL: "http://tramp.test" });
  const db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
  await db.pool.query(SEED);
  let offsetMs = 0;
  const start = Date.parse("2026-11-17T09:00:00+01:00");
  const real = buildPorts(env);
  const ports = { ...real, clock: { today: () => "2026-11-17", now: () => brusselsDateTime(new Date(start + offsetMs)) } };
  const fake = (kind: "google" | "microsoft") =>
    oidcProvider({ kind, authorizeEndpoint: `${provider.base}/authorize`, tokenEndpoint: `${provider.base}/token`, userinfoEndpoint: `${provider.base}/userinfo`, clientId: `${kind}-client`, clientSecret: "test-secret-not-real" });
  const dns = new Map<string, string[]>();
  const txtOf = async (name: string): Promise<string[]> => {
    const found = dns.get(name);
    if (found === undefined) throw Object.assign(new Error(`queryTxt ENOTFOUND ${name}`), { code: "ENOTFOUND" });
    return found;
  };
  const undoDeps = setSignInDeps({ secretKey: () => Buffer.alloc(32, 7), sso: (kind) => fake(kind), txtOf, trustProxyHeaders: () => true });
  const notices: Rig["notices"] = [];
  const { app } = await buildApp({ env, ports, ...(opts.routesDir === undefined ? {} : { routesDir: opts.routesDir }) });
  // after buildApp: the merged notices part registers the real port when its route file loads; this one stands in for it
  const undoNotices = registerAreaPort("notices", {
    send: async (input) => {
      notices.push({ kind: input.kind, recipientPersonId: input.recipientPersonId, facts: input.facts });
      return { noticeId: `ntc_test${notices.length.toString().padStart(4, "0")}`, created: true };
    },
  }, { standIn: true });
  return {
    app,
    db,
    notices,
    dns,
    ports,
    later: (m) => void (offsetMs += m * 60_000),
    nowMs: () => start + offsetMs,
    providerSays: provider.says,
    async call(method, url, body, token, headers) {
      const res = await app.inject({ method: method as "GET", url, headers: { ...(headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { payload: body as object }) });
      const json = (res.body ? JSON.parse(res.body) : {}) as Record<string, unknown>;
      const error = json["error"] as { code?: string; message?: string } | undefined;
      return { status: res.statusCode, json, code: error?.code ?? null, message: error?.message ?? "" };
    },
    async close() {
      await app.close();
      await db.close();
      undoDeps();
      undoNotices();
      provider.close();
      pg.stop();
    },
  };
}
