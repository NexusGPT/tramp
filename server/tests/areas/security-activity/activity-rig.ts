import { spawnSync } from "node:child_process";
import { expect } from "vitest";
import { expectStatus, SERVER_DIR, startRig } from "../../high-risk/rig.js";
import type { Answer, Rig } from "../../high-risk/rig.js";

/**
 * The Activity tests run the REAL service (buildApp, every route file, server-core) on a scratch database with the
 * demo seed of 17 Nov 2026 (tests/high-risk/rig.ts). People sign in through `npm run session`, like the journeys.
 * Needs TRAMP_DATABASE_URL (a local throwaway Postgres); without it each test file is skipped.
 */
export const DB = process.env.TRAMP_DATABASE_URL;
export const DELVAUX = "bill_dt2026118";
export const AURORE = "ent_aurore01";
export const LUMEN = "ent_lumen001";
export const CAMILLE = "per_camille1";
export const MARC = "per_marc0001";

export interface ActivityEvent {
  id: string;
  at: string;
  kind: string;
  words: string;
  action: string;
  text: string;
  actor: { type: string; id: string | null; name: string | null };
  record: { id: string; type: string | null; label: string | null };
  entity: { id: string; name: string } | null;
  affectedPerson: { id: string; name: string } | null;
  ownItem: boolean;
}
export interface ActivityPage {
  events: ActivityEvent[];
  nextCursor: string | null;
}

export interface ActivityRig {
  rig: Rig;
  tokens: Record<string, string>;
  call(who: string, method: string, url: string, body?: unknown): Promise<Answer>;
  page(who: string, query?: string): Promise<ActivityPage>;
}

export async function startActivityRig(name: string, people: string[]): Promise<ActivityRig> {
  const rig = await startRig({ name, seed: true });
  const tokens: Record<string, string> = {};
  for (const who of people) {
    const r = spawnSync("npm", ["run", "--silent", "session", "--", who], { cwd: SERVER_DIR, encoding: "utf8", env: { ...process.env, TRAMP_DATABASE_URL: rig.dbUrl ?? "" } });
    if (r.status !== 0) throw new Error(`session ${who}: exit ${r.status} ${r.stderr}`);
    tokens[who] = r.stdout.trim();
  }
  const call: ActivityRig["call"] = (who, method, url, body) => rig.call(method, url, { token: tokens[who] ?? "", ...(body === undefined ? {} : { body }) });
  const page: ActivityRig["page"] = async (who, query = "") => {
    const a = await call(who, "GET", `/v1/activity${query}`);
    expectStatus(a, 200, `listActivity ${query} as ${who}`);
    return a.body as ActivityPage;
  };
  return { rig, tokens, call, page };
}

/** Newest first: each event's (at, id) is not after the previous one's. */
export function expectNewestFirst(events: readonly ActivityEvent[]): void {
  for (let i = 1; i < events.length; i++) {
    const [a, b] = [events[i - 1], events[i]];
    if (a === undefined || b === undefined) continue;
    const older = a.at > b.at || (a.at === b.at && a.id > b.id);
    expect(older, `event ${i} (${b.at} ${b.id}) must be older than event ${i - 1} (${a.at} ${a.id})`).toBe(true);
  }
}

/**
 * One event-log row written straight to the table, as the core writes it for a part not built yet (the suppliers
 * part's bank change) or with the detail a future writer will store (before, after, an affected person). Each test
 * file writes its own rows with its own ids, so no test depends on another test's rows.
 */
export function insertEvent(
  rig: Rig,
  row: { id: string; personId: string; action: string; recordId: string; at: string; detail?: Record<string, unknown> },
): void {
  const org = rig.sql(`SELECT organisation_id FROM person WHERE id = '${row.personId}'`)[0]?.[0];
  if (org === undefined) throw new Error(`no person ${row.personId}`);
  const detail = JSON.stringify(row.detail ?? {});
  if (detail.includes("$$")) throw new Error("a detail may not hold $$");
  rig.sql(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail)
    VALUES ('${row.id}', '${org}', '${row.personId}', '${row.action}', '${row.recordId}', '${row.at}', $$${detail}$$::jsonb)`);
}

/** The first id a query of the seed answers (fails loudly when the seed has none). */
export function firstId(rig: Rig, query: string, prefix: string): string {
  const id = rig.sql(query)[0]?.[0] ?? "";
  expect(id, `the seed holds a row for: ${query}`).toMatch(new RegExp(`^${prefix}_`));
  return id;
}

export const SOFIA = "per_sofia001";
