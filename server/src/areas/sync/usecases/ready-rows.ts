import type { Db } from "../adapters/db.js";
import { readySubjects } from "../adapters/subject-store.js";
import type { Subject } from "../adapters/subject-store.js";

/** A row of the Ready tab (4.3) and of Ready to export (4.7): a subject whose codings are all ready and not yet sent. */
export interface ReadyRow {
  subjectType: Subject["kind"];
  subjectId: string;
  entityId: string;
  state: "ready";
  accountingDate: string;
  amount: { cents: number; currency: string };
  counterparty: string;
  accounts: Array<{ code: string | null; name: string | null }>;
}

/** A ready subject a required field keeps out of Ready to export, with the fields it lacks (SYNC-24). */
export interface BlockedRow {
  subjectId: string;
  entityId: string;
  missing: string[];
}

/** Item states that take a subject out of the Ready tab: it is on another tab (Failed, Synced, Skipped, …). */
const ON_ANOTHER_TAB = ["queued", "synced", "failed", "exported", "marked_synced", "skipped", "deleted_in_software"];

/**
 * The ready subjects of one entity not yet on another tab. With `requireFields` (a file connection's export) a subject
 * missing a field marked required to sync is left out and named instead.
 */
export async function readyRowsOf(db: Db, entityId: string, opts: { requireFields: boolean; kind?: string; onlyIds?: readonly string[] | null }): Promise<{ rows: ReadyRow[]; blocked: BlockedRow[]; subjects: Subject[] }> {
  const subjects = (await readySubjects(db, entityId, opts.onlyIds ?? null)).filter((s) => opts.kind === undefined || s.kind === opts.kind);
  const taken = await db.query(`SELECT DISTINCT subject_id FROM sync_item WHERE entity_id = $1 AND subject_id = ANY($2::text[]) AND state = ANY($3::text[])`, [
    entityId,
    subjects.map((s) => s.movementId),
    ON_ANOTHER_TAB,
  ]);
  const elsewhere = new Set(taken.rows.map((r) => String(r.subject_id)));
  const rows: ReadyRow[] = [];
  const blocked: BlockedRow[] = [];
  const kept: Subject[] = [];
  for (const s of subjects) {
    if (elsewhere.has(s.movementId)) continue;
    if (opts.requireFields && s.missingFields.length > 0) {
      blocked.push({ subjectId: s.movementId, entityId, missing: s.missingFields });
      continue;
    }
    kept.push(s);
    rows.push({
      subjectType: s.kind,
      subjectId: s.movementId,
      entityId,
      state: "ready",
      accountingDate: s.date,
      amount: { cents: s.amountCents, currency: s.currency },
      counterparty: s.counterparty,
      accounts: s.lines.map((l) => ({ code: l.accountCode, name: l.accountName })),
    });
  }
  return { rows, blocked, subjects: kept };
}
