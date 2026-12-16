import type { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import type { ListAddressesQuery } from "../bodies.js";
import { intakeSql } from "../store.js";
import { ADDRESS_SELECT, IN_SCOPE, addressView, scopeValues } from "./address-view.js";
import type { AddressRow } from "./address-view.js";

/** GET /v1/intake-addresses (W1, W4, read): the addresses in the session's scope, with their state and last email. */
export async function listIntakeAddresses(ctx: UseCaseContext, query: z.infer<typeof ListAddressesQuery>) {
  const session = sessionOf(ctx);
  const rows = await intakeSql(dbOf(ctx).pool)<AddressRow>(
    `${ADDRESS_SELECT} WHERE ${IN_SCOPE} AND ($4::text IS NULL OR a.entity_id = $4) AND ($5::text IS NULL OR a.purpose = $5) ORDER BY e.name NULLS FIRST, a.purpose, a.address`,
    [...scopeValues(session), query.entityId ?? null, query.purpose ?? null],
  );
  return { items: rows.map(addressView) };
}
