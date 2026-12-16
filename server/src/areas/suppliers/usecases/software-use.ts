import { ApiFailure } from "../../../ports/http.js";
import { parseOr400 } from "../domain/basics.js";
import { addDays } from "../domain/dates.js";
import { SoftwareUseQuery } from "../domain/schemas.js";
import type { Deps } from "./deps.js";

const DEFAULT_DAYS = 30;

/**
 * GET /v1/software-use (SUP-50), right `read_software_use` (a member is refused by the core, HR-SUP-14): per app,
 * the seats, and the people active or inactive within `days` (default 30), read from `app_usage`, which the
 * sign-in system's connection fills. Only names, emails and dates leave: never a key or a token of that system.
 * With no row at all the organisation has no sign-in system linked: `upstream_down` says so.
 */
export async function softwareUse(d: Deps, query: unknown): Promise<Record<string, unknown>> {
  const q = parseOr400(SoftwareUseQuery, query);
  const days = q.days ?? DEFAULT_DAYS;
  const since = addDays(d.ports.clock.today(), -days);
  const rows = (
    await d.db.pool.query<{ app_name: string; supplier_id: string | null; person_email: string; person_id: string | null; last: string | null }>(
      `SELECT app_name, supplier_id, person_email, person_id, to_char(last_sign_in_at, 'YYYY-MM-DD') AS last
         FROM app_usage WHERE organisation_id = $1 AND ($2::text IS NULL OR app_name = $2) ORDER BY app_name, person_email`,
      [d.session.organisationId, q.app ?? null],
    )
  ).rows;
  if (rows.length === 0 && q.app === undefined) {
    throw new ApiFailure("upstream_down", "no sign-in system is linked: connect Google Workspace or Microsoft Entra to see who uses which software");
  }
  const apps = new Map<string, { app: string; supplierId: string | null; seats: number; active: string[]; inactive: string[] }>();
  for (const r of rows) {
    const a = apps.get(r.app_name) ?? { app: r.app_name, supplierId: r.supplier_id, seats: 0, active: [], inactive: [] };
    a.seats += 1;
    (r.last !== null && r.last >= since ? a.active : a.inactive).push(r.person_email);
    apps.set(r.app_name, a);
  }
  return { days, since, apps: [...apps.values()] };
}
