import type { ChartList } from "../../../adapters/accounting/port.js";
import { newIdOf } from "./db.js";
import type { Db } from "./db.js";

const SINGLE_KINDS = new Set(["ledger_account", "vat_code", "cost_centre"]);

/**
 * Writes one list of the software's chart into the coding area's stores (spec section 5: accounting_field and
 * field_option, origin `accounting_software` or `file`, the software's id in external_ref). The organisation keeps ONE
 * field per single kind (one ledger account field: it is never duplicated, disabled or deleted); options are matched on
 * their external_ref and a new one is visible for the connection's entity only (SYNC-13: "shows each entity only the
 * values of its company"). Returns the number of options read.
 */
export async function writeChartList(db: Db, input: { organisationId: string; entityId: string | null; provider: string; origin: "accounting_software" | "file"; list: ChartList }): Promise<number> {
  const { organisationId, entityId, provider, origin, list } = input;
  const ref = `${provider}:${list.remoteId}`;
  const found = await db.query(
    `SELECT id FROM accounting_field WHERE organisation_id = $1 AND (external_ref = $2 OR (kind = $3 AND $4 AND origin <> 'tramp_only')) ORDER BY (external_ref = $2) DESC, id LIMIT 1`,
    [organisationId, ref, list.kind, SINGLE_KINDS.has(list.kind)],
  );
  let fieldId = found.rows[0]?.id as string | undefined;
  if (fieldId === undefined) {
    fieldId = newIdOf("af");
    await db.query(
      `INSERT INTO accounting_field (id, organisation_id, entity_id, kind, origin, external_ref, name, display_name, type, state, ai_eligible, splittable)
       VALUES ($1, $2, NULL, $3, $4, $5, $6, $6, 'single_select', 'active', true, $7)`,
      [fieldId, organisationId, list.kind, origin, ref, list.name, list.kind === "ledger_account"],
    );
  }
  for (const option of list.options) {
    const optionRef = `${provider}:${option.remoteId}`;
    const updated = await db.query(
      `UPDATE field_option SET code = $3, name = $4, visible = true,
              entity_ids = CASE WHEN cardinality(entity_ids) = 0 OR $5::text IS NULL OR $5 = ANY(entity_ids) THEN entity_ids ELSE array_append(entity_ids, $5) END
        WHERE field_id = $1 AND external_ref = $2`,
      [fieldId, optionRef, option.code, option.name, entityId],
    );
    if ((updated.rowCount ?? 0) > 0) continue;
    await db.query(
      `INSERT INTO field_option (id, organisation_id, field_id, code, name, visible, external_ref, entity_ids) VALUES ($1, $2, $3, $4, $5, true, $6, $7::text[])`,
      [newIdOf("afo"), organisationId, fieldId, option.code, option.name, optionRef, entityId === null ? [] : [entityId]],
    );
  }
  return list.options.length;
}

/** The option ids of the organisation's ledger account field visible for an entity (settings check: "account not in the chart"). */
export async function ledgerOptionIdsOf(db: Db, organisationId: string, entityId: string): Promise<Set<string>> {
  const r = await db.query(
    `SELECT o.id FROM field_option o JOIN accounting_field f ON f.id = o.field_id
      WHERE f.organisation_id = $1 AND f.kind = 'ledger_account' AND (cardinality(o.entity_ids) = 0 OR $2 = ANY(o.entity_ids))`,
    [organisationId, entityId],
  );
  return new Set(r.rows.map((x) => String(x.id)));
}
