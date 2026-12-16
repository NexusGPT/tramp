import type { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { SiteUseBody } from "../bodies.js";
import { hostOnly, siteOf } from "../domain/host.js";
import { intakeSql, newIntakeId, organisationSetting } from "../store.js";

/**
 * POST /v1/extension/site-use (EXT-12): the days a person used software sites. Kept only when the admin switched the
 * record on (Q3: off by default) and the person did not opt out; a value that is more than a host name is refused
 * before anything is kept (H12). Only a domain on the organisation's software list (dashboards.md `software_app`) is
 * kept, once per person, domain and day; the others are dropped, never stored.
 */
export async function recordSiteUse(ctx: UseCaseContext, body: z.infer<typeof SiteUseBody>) {
  const session = sessionOf(ctx);
  const sql = intakeSql(dbOf(ctx).pool);
  if ((await organisationSetting(sql, session.organisationId, "extension_site_record")) !== true) {
    throw new ApiFailure("not_allowed", "the organisation has not switched the software-site record on");
  }
  const optedOut = await sql(`SELECT 1 FROM client_install WHERE organisation_id = $1 AND person_id = $2 AND kind = 'extension' AND NOT record_sites`, [session.organisationId, session.personId]);
  if (optedOut.length > 0) throw new ApiFailure("not_allowed", "this person switched the software-site record off");
  const hosts = body.days.map((d) => hostOnly(d.domain));
  const bad = hosts.findIndex((h) => h === null);
  if (bad >= 0) throw new ApiFailure("invalid", "send host names only, never page addresses", { fields: [{ path: `/body/days/${bad}/domain`, problem: "not a host name" }] });
  const software = (await sql<{ domain: string }>(`SELECT DISTINCT lower(domain) AS domain FROM software_app WHERE organisation_id = $1`, [session.organisationId])).map((r) => r.domain);
  const stored: string[] = [];
  for (const [i, day] of body.days.entries()) {
    const domain = siteOf(hosts[i] ?? "", software);
    if (domain === null) continue;
    const ins = await sql<{ id: string }>(
      `INSERT INTO site_use (id, organisation_id, person_id, domain, day) SELECT $1, $2, $3, $4, $5::date
        WHERE NOT EXISTS (SELECT 1 FROM site_use WHERE person_id = $3 AND domain = $4 AND day = $5::date) RETURNING id`,
      [newIntakeId("stu"), session.organisationId, session.personId, domain, day.day],
    );
    if (ins[0] !== undefined) stored.push(ins[0].id);
  }
  return { id: stored[0] ?? null, stored: stored.length, dropped: body.days.length - stored.length };
}
