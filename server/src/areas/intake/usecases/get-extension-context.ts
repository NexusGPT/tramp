import type { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { ExtensionContextQuery } from "../bodies.js";
import { FETCH_MERCHANTS, TRAVEL_SITES } from "../constants.js";
import { hostOnly, siteOf } from "../domain/host.js";
import { intakeSql, organisationSetting } from "../store.js";

/**
 * GET /v1/extension/context?domain= (X1, X3, EXT-06, EXT-09, EXT-12): what the extension may show or do on one site.
 * The value is a host name only (H12): anything with a scheme, a path, a query or a port is refused `invalid`.
 * Parts owned by areas that have not landed say so by name instead of answering an empty value: the published travel
 * rules (travel.md, spine 8) and the organisation's software list (dashboards.md `software_app`).
 */
export async function getExtensionContext(ctx: UseCaseContext, query: z.infer<typeof ExtensionContextQuery>) {
  const session = sessionOf(ctx);
  const host = hostOnly(query.domain);
  if (host === null) throw new ApiFailure("invalid", "send a host name only, never a page address", { fields: [{ path: "/query/domain", problem: "not a host name" }] });
  const sql = intakeSql(dbOf(ctx).pool);
  const install = (
    await sql<{ fetch_receipts: boolean; record_sites: boolean }>(
      `SELECT fetch_receipts, record_sites FROM client_install WHERE organisation_id = $1 AND person_id = $2 AND kind = 'extension' ORDER BY last_seen_at DESC, id LIMIT 1`,
      [session.organisationId, session.personId],
    )
  )[0];
  const fetchAllowed = (await organisationSetting(sql, session.organisationId, "extension_fetch_receipts")) === true;
  const siteRecordOn = (await organisationSetting(sql, session.organisationId, "extension_site_record")) === true;
  const fetchOn = fetchAllowed && install?.fetch_receipts === true;
  return {
    domain: host,
    travelSite: siteOf(host, TRAVEL_SITES) !== null,
    travelRules: null,
    travelRulesState: "not_built: the published travel rules come with the travel area (travel.md)",
    fetchMerchant: fetchOn ? siteOf(host, FETCH_MERCHANTS) : null,
    softwareDomain: null,
    softwareDomainState: "not_built: the software list comes with the reporting area (dashboards.md software_app)",
    switches: {
      fetchReceiptsAllowed: fetchAllowed,
      siteRecordOn,
      fetchReceipts: install?.fetch_receipts ?? false,
      recordSites: install?.record_sites ?? true,
    },
  };
}
