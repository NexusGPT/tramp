import type { z } from "zod";
import { dbOf, notFound, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UpdateAddressBody } from "../bodies.js";
import type { Route } from "../constants.js";
import { routeValueProblem } from "../domain/address.js";
import { intakeSql } from "../store.js";
import { ADDRESS_SELECT, IN_SCOPE, addressView, checkAddress, scopeValues } from "./address-view.js";
import type { AddressRow } from "./address-view.js";

/**
 * PATCH /v1/intake-addresses/{intakeAddressId} (W1: change, Stop). The changed address passes the same rules as a new
 * one; `state: stopped` ends the reading of it (the mailbox job skips a stopped address) and keeps its log.
 */
export async function updateIntakeAddress(ctx: UseCaseContext, intakeAddressId: string, body: z.infer<typeof UpdateAddressBody>) {
  const session = sessionOf(ctx);
  const sql = intakeSql(dbOf(ctx).pool);
  const row = (await sql<AddressRow>(`${ADDRESS_SELECT} WHERE a.id = $4 AND ${IN_SCOPE}`, [...scopeValues(session), intakeAddressId]))[0];
  if (row === undefined) throw notFound();
  const next = {
    purpose: body.purpose ?? row.purpose,
    address: (body.address ?? row.address).trim().toLowerCase(),
    connectionId: body.connectionId ?? row.connection_id,
    route: (body.route ?? row.route) as Route,
    routeValue: body.routeValue === undefined ? row.route_value : body.routeValue,
    state: body.state ?? row.state,
  };
  const problem = routeValueProblem(next.route, next.routeValue);
  if (problem !== null) throw new ApiFailure("invalid", problem, { fields: [{ path: "/body/routeValue", problem }] });
  await checkAddress(sql, session, { id: row.id, entityId: row.entity_id, connectionId: next.connectionId, address: next.address, routeValue: next.routeValue });
  await sql(
    `UPDATE intake_address SET purpose = $3, address = $4, connection_id = $5, route = $6, route_value = $7, state = $8 WHERE id = $1 AND organisation_id = $2`,
    [row.id, session.organisationId, next.purpose, next.address, next.connectionId, next.route, next.routeValue, next.state],
  );
  return addressView((await sql<AddressRow>(`${ADDRESS_SELECT} WHERE a.id = $1 AND a.organisation_id = $2`, [row.id, session.organisationId]))[0] as AddressRow);
}
