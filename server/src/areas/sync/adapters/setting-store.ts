import { SUBJECT_KINDS, defaultSetting } from "../domain/rules.js";
import type { SubjectKind } from "../domain/rules.js";
import { newIdOf } from "./db.js";
import type { Db } from "./db.js";

/** One sync_setting row, or the section 7 defaults for a kind with no stored row (`stored: false`). */
export interface SettingRow {
  id: string | null;
  entityId: string;
  subjectKind: SubjectKind;
  enabled: boolean;
  entryKind: "journal_entry" | "expense" | "supplier_bill" | "transfer";
  accounts: Record<string, string> | null;
  journalId: string | null;
  dateUsed: "execution" | "booking";
  syncCurrency: string;
  sendFiles: boolean;
  nightly: boolean;
  billsOnApproval: boolean;
  stored: boolean;
}

function rowOf(r: Record<string, unknown>): SettingRow {
  return {
    id: String(r.id),
    entityId: String(r.entity_id),
    subjectKind: r.subject_kind as SubjectKind,
    enabled: r.enabled === true,
    entryKind: (r.entry_kind as SettingRow["entryKind"]) ?? "journal_entry",
    accounts: (r.accounts as Record<string, string> | null) ?? null,
    journalId: (r.journal_id as string | null) ?? null,
    dateUsed: r.date_used as SettingRow["dateUsed"],
    syncCurrency: String(r.sync_currency),
    sendFiles: r.send_files === true,
    nightly: r.nightly === true,
    billsOnApproval: r.bills_on_approval === true,
    stored: true,
  };
}

/** One row per subject kind of the entity, in the order of SUBJECT_KINDS: the stored row, or the defaults. */
export async function settingsOf(db: Db, entityId: string): Promise<SettingRow[]> {
  const r = await db.query(`SELECT * FROM sync_setting WHERE entity_id = $1 ORDER BY id`, [entityId]);
  const stored = new Map<string, SettingRow>();
  for (const row of r.rows) if (!stored.has(String(row.subject_kind))) stored.set(String(row.subject_kind), rowOf(row));
  return SUBJECT_KINDS.map((k) => stored.get(k) ?? { ...defaultSetting(k), id: null, entityId, stored: false });
}

export async function settingOf(db: Db, entityId: string, kind: SubjectKind): Promise<SettingRow> {
  return (await settingsOf(db, entityId)).find((s) => s.subjectKind === kind)!;
}

/** The entities of the copy with a nightly setting on (the nightly job's list). */
export async function nightlyEntities(db: Db): Promise<string[]> {
  const r = await db.query(`SELECT DISTINCT entity_id FROM sync_setting WHERE nightly AND enabled ORDER BY entity_id`);
  return r.rows.map((x) => String(x.entity_id));
}

/** Writes one kind's row: updates the stored row of (entity, kind), or inserts it. */
export async function saveSetting(db: Db, organisationId: string, s: Omit<SettingRow, "id" | "stored">): Promise<void> {
  const values = [s.enabled, s.entryKind, s.accounts === null ? null : JSON.stringify(s.accounts), s.journalId, s.dateUsed, s.syncCurrency, s.sendFiles, s.nightly, s.billsOnApproval];
  const updated = await db.query(
    `UPDATE sync_setting SET enabled = $3, entry_kind = $4, accounts = $5::jsonb, journal_id = $6, date_used = $7, sync_currency = $8, send_files = $9,
       nightly = $10, bills_on_approval = $11 WHERE entity_id = $1 AND subject_kind = $2`,
    [s.entityId, s.subjectKind, ...values],
  );
  if ((updated.rowCount ?? 0) > 0) return;
  await db.query(
    `INSERT INTO sync_setting (id, organisation_id, entity_id, subject_kind, enabled, entry_kind, accounts, journal_id, date_used, sync_currency, send_files, nightly, bills_on_approval)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13)`,
    [newIdOf("sset"), organisationId, s.entityId, s.subjectKind, ...values],
  );
}
