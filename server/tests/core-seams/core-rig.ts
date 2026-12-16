import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/app.js";
import { registerRolePolicy } from "../../src/core/access.js";
import { CAMILLE, startRig, type Answer, type Rig, type RigOptions } from "../high-risk/rig.js";

/**
 * The shared setup of the database tests of tests/core-seams: the rig (scratch database, demo seed) with the 0004
 * columns this lane writes (names agreed with schema-seams-v2), added only when the database is still at 0003, Camille signed in, and
 * a second app serving the stand-in version 2 route files of routes-fixture/.
 */
export const EVENT_0004 = `ALTER TABLE event_log ADD COLUMN IF NOT EXISTS actor_type text NOT NULL DEFAULT 'person' CHECK (actor_type IN ('person','tramp','ai','scim','hr','developer_key')),
  ADD COLUMN IF NOT EXISTS actor_id text, ADD COLUMN IF NOT EXISTS token_id text CHECK (token_id ~ '^dtk_[0-9a-z]{6,40}$'), ADD COLUMN IF NOT EXISTS acts_for_id text,
  ADD COLUMN IF NOT EXISTS kind text, ADD COLUMN IF NOT EXISTS subject_type text, ADD COLUMN IF NOT EXISTS subject_id text, ADD COLUMN IF NOT EXISTS entity_id text,
  ADD COLUMN IF NOT EXISTS affected_person_id text, ADD COLUMN IF NOT EXISTS own_item boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS "before" jsonb,
  ADD COLUMN IF NOT EXISTS "after" jsonb, ADD COLUMN IF NOT EXISTS ip text, ADD COLUMN IF NOT EXISTS method text`;

export interface CoreRig {
  rig: Rig;
  fixtureApp: FastifyInstance;
  camille: { token: string; personId: string; organisationId: string };
  /** Unregisters what a test registered, in reverse order (call in afterAll / at the end of a test). */
  undo: Array<() => void>;
  inject(method: string, url: string, o?: { token?: string; body?: string; type?: string }): Promise<Answer>;
  close(): Promise<void>;
}

export async function startCoreRig(name: string, extra: Pick<RigOptions, "fixtures"> = {}): Promise<CoreRig> {
  const rig = await startRig({ name, seed: true, ...extra });
  rig.sql(EVENT_0004); // before the first write: the writers check the columns once per pool
  rig.sql(`ALTER TABLE document ADD COLUMN IF NOT EXISTS sha256 text CHECK (sha256 ~ '^[0-9a-f]{64}$')`);
  const s = await rig.signIn(CAMILLE);
  const undo: Array<() => void> = [];
  const allowed = ["manage_reports", "read_reports", "manage_cards", "read_invoice", "credit_invoice", "manage_ai_providers", "manage_ai_limits", "reconcile_ai_charge", "read_limit", "read_close"];
  undo.push(registerRolePolicy({ name: "core-seams-test", decide: ({ action }) => (allowed.includes(action) ? "allow" : "abstain") }));
  const routesDir = fileURLToPath(new URL("./routes-fixture", import.meta.url));
  const fixtureApp = (await buildApp({ env: rig.env, ports: rig.ports, routesDir })).app;
  const inject: CoreRig["inject"] = async (method, url, o = {}) => {
    const headers: Record<string, string> = { ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.type ? { "content-type": o.type } : {}) };
    const res = await fixtureApp.inject({ method: method as "POST", url, headers, ...(o.body !== undefined ? { payload: o.body } : {}) });
    return { status: res.statusCode, body: res.body ? (JSON.parse(res.body) as unknown) : null, text: res.body };
  };
  const close = async () => {
    while (undo.length > 0) undo.pop()?.();
    await fixtureApp.close();
    await rig.close();
  };
  return { rig, fixtureApp, camille: { token: s.token, personId: s.personId, organisationId: s.me.organisation.id }, undo, inject, close };
}
