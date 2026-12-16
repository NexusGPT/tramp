import type { z } from "zod";
import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UpdateClientBody } from "../bodies.js";
import { intakeSql, organisationSetting } from "../store.js";
import { CLIENT_SELECT, clientView } from "./client-view.js";
import type { ClientRow } from "./client-view.js";

/**
 * PATCH /v1/clients/{clientId}: the person's own switches (X4). Switching fetching or the site record ON needs the
 * organisation's setting (extension.md section 5, Q2 and Q3: off by default); switching either OFF always works.
 * Another person's install answers not_found, as if it did not exist.
 */
export async function updateClient(ctx: UseCaseContext, clientId: string, body: z.infer<typeof UpdateClientBody>) {
  const session = sessionOf(ctx);
  const sql = intakeSql(dbOf(ctx).pool);
  const row = (await sql<ClientRow>(`${CLIENT_SELECT} WHERE ci.id = $1 AND ci.organisation_id = $2 AND ci.person_id = $3`, [clientId, session.organisationId, session.personId]))[0];
  if (row === undefined) throw notFound();
  if (body.fetchReceipts === true && (await organisationSetting(sql, session.organisationId, "extension_fetch_receipts")) !== true) {
    throw new ApiFailure("not_allowed", "the organisation has not switched receipt fetching on");
  }
  if (body.recordSites === true && (await organisationSetting(sql, session.organisationId, "extension_site_record")) !== true) {
    throw new ApiFailure("not_allowed", "the organisation has not switched the software-site record on");
  }
  const fetch = body.fetchReceipts === undefined ? row.fetch_receipts : (body.fetchReceipts ?? false);
  const record = body.recordSites === undefined ? row.record_sites : (body.recordSites ?? true);
  await sql(`UPDATE client_install SET fetch_receipts = $3, record_sites = $4 WHERE id = $1 AND organisation_id = $2`, [clientId, session.organisationId, fetch, record]);
  return clientView({ ...row, fetch_receipts: fetch, record_sites: record });
}
