import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ENTITY_FIELD_NAMES, ENTITY_FIELDS } from "../columns.js";
import type { EntityField } from "../columns.js";
import { idWith, plainIban } from "../input.js";
import { RowFields } from "./import-rows.js";
import { readImport, recheck } from "./import-store.js";

/**
 * POST /v1/entity-imports/{importId}/confirm (confirmEntityImport, rule 17: "Bulk add saves all rows or none").
 * Inside ONE transaction: the import is locked and checked again against the group as it is now; any row with a
 * problem refuses the whole confirm (400 naming the rows) and saves no entity; then every entity is written with its
 * 5.2 fields (allowed currencies always hold the home currency), and the import is marked confirmed.
 */
export async function confirmEntityImport(ctx: UseCaseContext, importId: string): Promise<{ entities: Array<{ id: string; name: string }> }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  return withTransaction(db, async (client) => {
    await client.query(`SELECT id FROM organisation WHERE id = $1 FOR UPDATE`, [session.organisationId]);
    const current = await readImport(client, session, importId, true);
    if (current.state === "confirmed") throw new ApiFailure("conflict", "this import is already confirmed");
    const rows = await recheck(client, session.organisationId, current.rows);
    const bad = rows.filter((r) => r.problems.length > 0);
    if (bad.length > 0) {
      throw new ApiFailure("invalid", `no entity saved: ${bad.map((r) => `row ${r.index}: ${r.problems.join("; ")}`).join(" | ")}`, {
        fields: bad.map((r) => ({ path: `rows.${r.index}`, problem: r.problems.join("; ") })),
      });
    }
    const parsed = rows.map((r) => ({ index: r.index, fields: RowFields.parse(r.fields) }));
    const created: Array<{ id: string; name: string }> = [];
    for (const { fields } of parsed) {
      const id = idWith("ent");
      const name = fields.name ?? "";
      const accounts = fields.iban ? [{ iban: fields.iban, bank: "other", label: `Account ${plainIban(fields.iban).slice(-4)}` }] : [];
      const cols = ["id", "organisation_id", "name", "mailbox", "bank_accounts", "created_at"];
      const values: unknown[] = [id, session.organisationId, name, null, JSON.stringify(accounts), ctx.ports.clock.now()];
      const casts = ["", "", "", "", "::jsonb", "::timestamptz"];
      const home = fields.homeCurrency;
      const allowed = home === undefined ? fields.allowedCurrencies : [...new Set([home, ...(fields.allowedCurrencies ?? [])])];
      const given: Partial<Record<EntityField, unknown>> = { ...fields, allowedCurrencies: allowed };
      for (const f of ENTITY_FIELD_NAMES) {
        const v = given[f];
        if (v === undefined || v === null) continue;
        cols.push(ENTITY_FIELDS[f]);
        values.push(f === "address" ? JSON.stringify(v) : v);
        casts.push(f === "address" ? "::jsonb" : f === "allowedCurrencies" ? "::text[]" : "");
      }
      await client.query(`INSERT INTO entity (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}${casts[i]}`).join(", ")})`, values);
      created.push({ id, name });
    }
    await client.query(`UPDATE organisation SET has_subsidiaries = true WHERE id = $1 AND (SELECT count(*) FROM entity WHERE organisation_id = $1) >= 2`, [session.organisationId]);
    await client.query(`UPDATE entity_import SET rows = $3::jsonb, state = 'confirmed', confirmed_at = $4 WHERE id = $1 AND organisation_id = $2`, [
      importId, session.organisationId, JSON.stringify(rows), ctx.ports.clock.now(),
    ]);
    return { entities: created };
  });
}
