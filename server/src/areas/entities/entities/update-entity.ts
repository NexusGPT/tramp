import { dbOf, notFound, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ENTITY_FIELD_NAMES, ENTITY_FIELDS } from "../columns.js";
import type { EntityField } from "../columns.js";
import { requireHomeCurrencyFree } from "../domain/currency-rule.js";
import { plainVatNumber } from "../domain/vat-number.js";
import { invalidField, parseInput } from "../input.js";
import { EntityDetails, checkDetails } from "./entity-input.js";
import { readEntity } from "./entity-read.js";
import type { EntityView } from "./entity-view.js";
import { AMOUNT_STORES, holdingsOf } from "./holdings.js";

/** How each 5.2 value is written: a json column takes JSON text, an array a text[]. */
function sqlValue(field: EntityField, value: unknown): { sql: string; value: unknown } {
  if (field === "address" || field === "payingAccounts") return { sql: "::jsonb", value: value === null ? null : JSON.stringify(value) };
  if (field === "allowedCurrencies") return { sql: "::text[]", value };
  if (field === "vatNumber" && typeof value === "string") return { sql: "", value: plainVatNumber(value) };
  return { sql: "", value };
}

/**
 * PATCH /v1/entities/{entityId} (updateEntity): any 5.2 Details field. Order: the shape, then the checks that name a
 * field (ENT-02: a wrong check number is 400 naming vatNumber), then the parent's scope, then rule 6 (409 when the
 * home currency changes after a first amount). One transaction; the entity row is locked while the rule is read.
 */
export async function updateEntity(ctx: UseCaseContext, entityId: string, body: unknown): Promise<EntityView> {
  const d = parseInput(EntityDetails, body);
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const current = await readEntity(db.pool, session, entityId);
  checkDetails(d, current);
  if (d.parentEntityId) {
    if (d.parentEntityId === entityId) throw invalidField("parentEntityId", "an entity is not its own parent");
    if (!session.entityIds.includes(d.parentEntityId)) throw notFound();
  }
  // rule: the allowed currencies always hold the home currency, also when only the home currency is sent
  const allowed = d.homeCurrency === undefined || current.allowedCurrencies.includes(d.homeCurrency) || d.allowedCurrencies !== undefined
    ? d.allowedCurrencies
    : [d.homeCurrency, ...current.allowedCurrencies];
  const given: Partial<Record<EntityField, unknown>> = { ...d, allowedCurrencies: allowed };
  const fields = ENTITY_FIELD_NAMES.filter((f) => given[f] !== undefined);
  return withTransaction(db, async (client) => {
    await client.query(`SELECT 1 FROM entity WHERE id = $1 AND organisation_id = $2 FOR UPDATE`, [entityId, session.organisationId]);
    if (d.homeCurrency !== undefined && d.homeCurrency !== current.homeCurrency) {
      const amounts = await holdingsOf(client, entityId, AMOUNT_STORES);
      requireHomeCurrencyFree({ name: current.name, homeCurrency: current.homeCurrency, holdsAmounts: amounts.length > 0 }, d.homeCurrency);
    }
    const sets: string[] = [];
    const values: unknown[] = [entityId, session.organisationId];
    if (d.name !== undefined) {
      values.push(d.name);
      sets.push(`name = $${values.length}`);
    }
    for (const f of fields) {
      const v = sqlValue(f, given[f]);
      values.push(v.value);
      sets.push(`${ENTITY_FIELDS[f]} = $${values.length}${v.sql}`);
    }
    if (sets.length > 0) await client.query(`UPDATE entity SET ${sets.join(", ")} WHERE id = $1 AND organisation_id = $2`, values);
    return readEntity(client, session, entityId);
  });
}
