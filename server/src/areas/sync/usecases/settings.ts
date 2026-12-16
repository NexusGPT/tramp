import { z } from "zod";
import { V2 } from "@tramp/contracts";
import { dbOf, requireEntityInScope, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ledgerOptionIdsOf } from "../adapters/chart-store.js";
import { saveSetting, settingsOf } from "../adapters/setting-store.js";
import type { SettingRow } from "../adapters/setting-store.js";
import { SUBJECT_KINDS } from "../domain/rules.js";
import { parse } from "./parse.js";

const SettingInput = z
  .object({
    subjectKind: z.enum(SUBJECT_KINDS),
    enabled: z.boolean(),
    entryKind: z.enum(["journal_entry", "expense", "supplier_bill", "transfer"]).nullable(),
    accounts: z.record(z.string(), z.string()).nullable(),
    journalId: z.string().max(100).nullable(),
    dateUsed: z.enum(["execution", "booking"]),
    syncCurrency: V2.CurrencyCode,
    sendFiles: z.boolean(),
    nightly: z.boolean(),
    billsOnApproval: z.boolean(),
  })
  .strict();

export const UpdateSettingsBody = z.object({ rows: z.array(SettingInput).min(1).max(SUBJECT_KINDS.length) }).strict();

/** One row per subject kind (4.2): the stored row, or the section 7 defaults. */
export async function getSyncSettings(ctx: UseCaseContext, entityId: string): Promise<{ id: string; items: SettingRow[] }> {
  requireEntityInScope(sessionOf(ctx), entityId);
  return { id: entityId, items: await settingsOf(dbOf(ctx).pool, entityId) };
}

/**
 * Saves the rows of an entity. Every named account must be an option of the ledger account chart visible for this
 * entity ("account not in the chart, or of another company" → invalid, naming the field). Two rows of one kind → invalid.
 */
export async function updateSyncSettings(ctx: UseCaseContext, entityId: string, rawBody: unknown): Promise<{ id: string; items: SettingRow[] }> {
  const session = sessionOf(ctx);
  requireEntityInScope(session, entityId);
  const body = parse(UpdateSettingsBody, rawBody);
  const db = dbOf(ctx);
  const kinds = body.rows.map((r) => r.subjectKind);
  if (new Set(kinds).size !== kinds.length) throw new ApiFailure("invalid", "two rows name the same subject kind");
  const named = [...new Set(body.rows.flatMap((r) => Object.values(r.accounts ?? {})))];
  const foreign = await db.pool.query(`SELECT 1 FROM field_option WHERE id = ANY($1::text[]) AND organisation_id <> $2 LIMIT 1`, [named, session.organisationId]);
  if ((foreign.rowCount ?? 0) > 0) throw new ApiFailure("not_found", "no such record");
  const chart = await ledgerOptionIdsOf(db.pool, session.organisationId, entityId);
  const wrong: Array<{ path: string; problem: string }> = [];
  body.rows.forEach((row, i) => {
    for (const [name, optionId] of Object.entries(row.accounts ?? {})) {
      if (!chart.has(optionId)) wrong.push({ path: `rows.${i}.accounts.${name}`, problem: "not an account of this entity's chart" });
    }
  });
  if (wrong.length > 0) throw new ApiFailure("invalid", `${wrong.length} account(s) are not in the chart of this entity's company`, { fields: wrong });
  await withTransaction(db, async (tx) => {
    for (const row of body.rows) await saveSetting(tx, session.organisationId, { ...row, entityId, entryKind: row.entryKind ?? "journal_entry" });
  });
  return { id: entityId, items: await settingsOf(db.pool, entityId) };
}
