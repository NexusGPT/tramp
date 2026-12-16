import type { ConnectionView, SettingsApi } from "@tramp/contracts";
import type pg from "pg";
import type { z } from "zod";
import { dbOf, sessionOf } from "../core/index.js";
import { brusselsDateTime } from "../ports/clock.js";
import type { RouteInput, Session, UseCaseContext } from "../ports/index.js";
import { hasNexus } from "../ports/index.js";

/** docs/CONSTANTS.md C22: a bank consent lasts 90 days (MyBanx / PSD2). */
export const BANK_CONSENT_DAYS = 90;
/** docs/CONSTANTS.md C23 `[proposed]`: a bank link reads 'ends_soon' from 14 days left. */
export const CONSENT_ENDS_SOON_DAYS = 14;

type Queryable = Pick<pg.Pool | pg.PoolClient, "query">;

interface LinkRow {
  id: string;
  entity_id: string;
  entity_name: string;
  kind: ConnectionView["kind"];
  provider: ConnectionView["provider"];
  state: ConnectionView["state"];
  ends_on: string | null;
  days_left: number | null;
  last_read_at: Date | null;
  label: string;
}

/** Every link of the caller's entities, tenant-scoped in the query (organisation AND entities in scope). */
const LINKS = `
  SELECT c.id, c.entity_id, e.name AS entity_name, c.kind, c.provider, c.state, c.label, c.last_read_at,
         to_char(c.access_ends_on, 'YYYY-MM-DD') AS ends_on, (c.access_ends_on - $3::date)::int AS days_left
  FROM connection c JOIN entity e ON e.id = c.entity_id
  WHERE e.organisation_id = $1 AND c.entity_id = ANY($2::text[]) AND ($4::text IS NULL OR c.id = $4)
  ORDER BY e.created_at, e.id, (c.kind = 'mailbox'), c.provider, c.id`;

/** Invoices the mailbox search found (documents and bills whose source is 'mailbox'), per entity and week of the month. */
const FOUND = `
  SELECT entity_id, (extract(day FROM d)::int - 1) / 7 AS week, count(*)::int AS n
  FROM (SELECT entity_id, (created_at AT TIME ZONE 'Europe/Brussels')::date AS d FROM document WHERE source = 'mailbox' AND entity_id = ANY($1::text[])
        UNION ALL
        SELECT entity_id, (created_at AT TIME ZONE 'Europe/Brussels')::date AS d FROM bill WHERE source = 'mailbox' AND entity_id = ANY($1::text[])) found
  WHERE d >= date_trunc('month', $2::date)::date AND d <= $2::date
  GROUP BY 1, 2`;

/** A bank link with an end date reads its state from the days left; any other link keeps its recorded state. */
export function liveState(row: Pick<LinkRow, "kind" | "state" | "days_left">): ConnectionView["state"] {
  if (row.kind !== "bank" || row.days_left === null || row.state === "not_connected" || row.state === "not_available") return row.state;
  if (row.days_left < 0) return "expired";
  return row.days_left <= CONSENT_ENDS_SOON_DAYS ? "ends_soon" : "connected";
}

/** Weeks of the month up to today's: days 1-7, 8-14, 15-21, 22-28, 29-31. */
function weeksSoFar(today: string): number {
  return Math.floor((Number(today.slice(8, 10)) - 1) / 7) + 1;
}

function viewOf(row: LinkRow, found: Map<string, number[]>, weeks: number): ConnectionView {
  const bank = row.kind === "bank";
  const perWeek = found.get(row.entity_id) ?? [];
  const weekly = Array.from({ length: weeks }, (_, i) => perWeek[i] ?? 0);
  return {
    id: row.id,
    kind: row.kind,
    provider: row.provider,
    state: liveState(row),
    label: row.label,
    accessEndsOn: row.ends_on,
    daysLeft: bank && row.days_left !== null ? Math.max(0, row.days_left) : null,
    daysTotal: bank && row.ends_on !== null ? BANK_CONSENT_DAYS : null,
    lastReadAt: row.last_read_at === null ? null : brusselsDateTime(row.last_read_at),
    invoicesFoundThisMonth: bank ? null : weekly.reduce((a, b) => a + b, 0),
    weeklyFound: bank ? null : weekly,
  };
}

/** The views of the caller's links (all of them, or the one `connectionId`), with the entity each belongs to. */
export async function linksOf(q: Queryable, session: Session, today: string, connectionId: string | null = null) {
  const rows = (await q.query<LinkRow>(LINKS, [session.organisationId, session.entityIds, today, connectionId])).rows;
  const found = new Map<string, number[]>();
  for (const f of (await q.query<{ entity_id: string; week: number; n: number }>(FOUND, [rows.map((r) => r.entity_id), today])).rows) {
    const weeks = found.get(f.entity_id) ?? [];
    weeks[f.week] = f.n;
    found.set(f.entity_id, weeks);
  }
  return rows.map((row) => ({ entity: { id: row.entity_id, name: row.entity_name }, view: viewOf(row, found, weeksSoFar(today)), lastReadAt: row.last_read_at }));
}

const sending = (v: ConnectionView) => v.state === "connected" || v.state === "ends_soon";
const toRenew = (v: ConnectionView) => v.kind === "bank" && (v.state === "ends_soon" || v.state === "expired");

/** GET /v1/connections: Bank and mailbox links per entity, with the date an approval is due. */
export async function listConnections(ctx: UseCaseContext, _input: RouteInput<undefined, undefined, undefined>): Promise<z.infer<typeof SettingsApi.ConnectionsResponse>> {
  const session = sessionOf(ctx);
  const links = await linksOf(dbOf(ctx).pool, session, ctx.ports.clock.today());
  const groups = new Map<string, { entity: { id: string; name: string }; connections: ConnectionView[] }>();
  for (const l of links) {
    const group = groups.get(l.entity.id) ?? { entity: l.entity, connections: [] };
    group.connections.push(l.view);
    groups.set(l.entity.id, group);
  }
  // An entity with a link to renew comes first (the drawn order: Lumen's Belfius, then Aurore); otherwise entity order.
  const entities = [...groups.values()].sort((a, b) => Number(b.connections.some(toRenew)) - Number(a.connections.some(toRenew)));
  const reads = links.map((l) => l.lastReadAt).filter((d): d is Date => d !== null);
  const last = reads.length === 0 ? null : new Date(Math.max(...reads.map((d) => d.getTime())));
  return {
    dataMode: hasNexus(ctx.env) ? "full" : "photos_and_files_only",
    sourcesSending: links.filter((l) => sending(l.view)).length,
    sourcesTotal: links.length,
    toRenew: links.filter((l) => toRenew(l.view)).length,
    lastReadAt: last === null ? null : brusselsDateTime(last),
    entities,
  };
}
