import type { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import type { ListClientsQuery } from "../bodies.js";
import { intakeSql } from "../store.js";
import { CLIENT_SELECT, clientView } from "./client-view.js";
import type { ClientRow } from "./client-view.js";

/** GET /v1/clients (W5, manage_apps): the installs of the organisation, with person, version and last seen. */
export async function listClients(ctx: UseCaseContext, query: z.infer<typeof ListClientsQuery>) {
  const session = sessionOf(ctx);
  const rows = await intakeSql(dbOf(ctx).pool)<ClientRow>(
    `${CLIENT_SELECT} WHERE ci.organisation_id = $1 AND ($2::text IS NULL OR ci.person_id = $2) AND ($3::text IS NULL OR ci.kind = $3) ORDER BY ci.last_seen_at DESC, ci.id`,
    [session.organisationId, query.personId ?? null, query.kind ?? null],
  );
  return { items: rows.map(clientView) };
}
