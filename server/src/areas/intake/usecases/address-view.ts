import type { Session } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { PURPOSE_WORD } from "../constants.js";
import type { Purpose } from "../constants.js";
import type { Sql } from "../store.js";

export interface AddressRow { id: string; entity_id: string | null; entity_name: string | null; purpose: Purpose; address: string; connection_id: string; route: string; route_value: string | null; state: string; first_seen_at: Date | null; last_seen_at: Date | null; created_by: string }

export const ADDRESS_SELECT = `SELECT a.id, a.entity_id, e.name AS entity_name, a.purpose, a.address, a.connection_id, a.route, a.route_value, a.state, a.first_seen_at, a.last_seen_at, a.created_by
  FROM intake_address a LEFT JOIN entity e ON e.id = a.entity_id AND e.organisation_id = a.organisation_id`;

/** The rows of the session's scope: its entities' addresses, and the shared address when it sees the whole organisation. */
export const IN_SCOPE = `a.organisation_id = $1 AND (a.entity_id = ANY($2::text[]) OR (a.entity_id IS NULL AND $3::boolean))`;
export const scopeValues = (s: Session): unknown[] => [s.organisationId, s.entityIds, s.access.scope.kind === "organisation"];

/** The `intake_address` record as W1 shows it (extension.md section 5). */
export function addressView(r: AddressRow) {
  return {
    id: r.id, entityId: r.entity_id, entityName: r.entity_name, purpose: r.purpose, address: r.address, connectionId: r.connection_id, route: r.route, routeValue: r.route_value,
    state: r.state, firstSeenAt: r.first_seen_at?.toISOString() ?? null, lastSeenAt: r.last_seen_at?.toISOString() ?? null, createdBy: r.created_by,
  };
}

/**
 * The rules an address must meet before it is stored (W1 "Error"): its link is a mailbox of its entity, and no other
 * address of the organisation uses the same address and route value (unique (organisation, lower(address),
 * route_value), extension.md section 5): 409 conflict "This address already serves Bills for Lumen."
 */
export async function checkAddress(sql: Sql, session: Session, a: { id: string | null; entityId: string | null; connectionId: string; address: string; routeValue: string | null }): Promise<void> {
  const link = (await sql<{ entity_id: string; kind: string }>(`SELECT c.entity_id, c.kind FROM connection c JOIN entity e ON e.id = c.entity_id WHERE c.id = $1 AND e.organisation_id = $2`, [a.connectionId, session.organisationId]))[0];
  if (link === undefined || link.kind !== "mailbox" || (a.entityId !== null && link.entity_id !== a.entityId)) {
    throw new ApiFailure("invalid", "the link is not a mailbox of that entity", { fields: [{ path: "/body/connectionId", problem: "not a mailbox of that entity" }] });
  }
  const other = (
    await sql<{ purpose: Purpose; entity_name: string | null }>(
      `SELECT a.purpose, e.name AS entity_name FROM intake_address a LEFT JOIN entity e ON e.id = a.entity_id
        WHERE a.organisation_id = $1 AND lower(a.address) = lower($2) AND a.route_value IS NOT DISTINCT FROM $3 AND a.id IS DISTINCT FROM $4 LIMIT 1`,
      [session.organisationId, a.address, a.routeValue, a.id],
    )
  )[0];
  if (other !== undefined) throw new ApiFailure("conflict", `This address already serves ${PURPOSE_WORD[other.purpose]} for ${other.entity_name ?? "the whole organisation"}.`);
}
