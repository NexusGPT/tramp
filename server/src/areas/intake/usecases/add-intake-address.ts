import type { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { AddAddressBody } from "../bodies.js";
import { routeValueProblem } from "../domain/address.js";
import { intakeSql, newIntakeId } from "../store.js";
import { ADDRESS_SELECT, addressView, checkAddress } from "./address-view.js";
import type { AddressRow } from "./address-view.js";

/**
 * POST /v1/intake-addresses (W1, EXT-22, manage_intake): one address of one purpose on one mailbox link, state
 * "Waiting for the first email". Its entity and its link are already checked in scope by the core. The shared
 * address of the organisation (no entity, bill-pay's BILL-01) is a bills address of a session that sees every entity.
 */
export async function addIntakeAddress(ctx: UseCaseContext, body: z.infer<typeof AddAddressBody>) {
  const session = sessionOf(ctx);
  const problem = routeValueProblem(body.route, body.routeValue);
  if (problem !== null) throw new ApiFailure("invalid", problem, { fields: [{ path: "/body/routeValue", problem }] });
  if (body.entityId === null && (body.purpose !== "bills" || session.access.scope.kind !== "organisation")) {
    throw new ApiFailure("invalid", "only a bills address may serve the whole organisation", { fields: [{ path: "/body/entityId", problem: "required for this purpose" }] });
  }
  const sql = intakeSql(dbOf(ctx).pool);
  const address = body.address.trim().toLowerCase();
  await checkAddress(sql, session, { id: null, entityId: body.entityId, connectionId: body.connectionId, address, routeValue: body.routeValue });
  const id = newIntakeId("ina");
  await sql(
    `INSERT INTO intake_address (id, organisation_id, entity_id, purpose, address, connection_id, route, route_value, state, first_seen_at, last_seen_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'waiting_first_mail', NULL, NULL, $9)`,
    [id, session.organisationId, body.entityId, body.purpose, address, body.connectionId, body.route, body.routeValue, session.personId],
  );
  return addressView((await sql<AddressRow>(`${ADDRESS_SELECT} WHERE a.id = $1 AND a.organisation_id = $2`, [id, session.organisationId]))[0] as AddressRow);
}
