import type { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import type { RegisterClientBody } from "../bodies.js";
import { intakeSql, newIntakeId } from "../store.js";
import { CLIENT_SELECT, clientView } from "./client-view.js";
import type { ClientRow } from "./client-view.js";

/** POST /v1/clients (EXT-01, EXT-16): the install of this person, browser and kind; a second call from it updates it. */
export async function registerClient(ctx: UseCaseContext, body: z.infer<typeof RegisterClientBody>) {
  const session = sessionOf(ctx);
  const sql = intakeSql(dbOf(ctx).pool);
  const now = ctx.ports.clock.now();
  const found = await sql<{ id: string }>(
    `SELECT id FROM client_install WHERE organisation_id = $1 AND person_id = $2 AND kind = $3 AND browser IS NOT DISTINCT FROM $4 ORDER BY created_at, id LIMIT 1`,
    [session.organisationId, session.personId, body.kind, body.browser],
  );
  const id = found[0]?.id ?? newIntakeId("cli");
  if (found[0] === undefined) {
    await sql(
      `INSERT INTO client_install (id, organisation_id, person_id, kind, browser, version, managed, fetch_receipts, record_sites, last_seen_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, false, true, $8::timestamptz, $8::timestamptz)`,
      [id, session.organisationId, session.personId, body.kind, body.browser, body.version, body.managed, now],
    );
  } else {
    await sql(`UPDATE client_install SET version = $3, managed = $4, last_seen_at = $5::timestamptz WHERE id = $1 AND organisation_id = $2`, [id, session.organisationId, body.version, body.managed, now]);
  }
  return clientView((await sql<ClientRow>(`${CLIENT_SELECT} WHERE ci.id = $1 AND ci.organisation_id = $2`, [id, session.organisationId]))[0] as ClientRow);
}
