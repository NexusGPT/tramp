import type { V2 } from "@tramp/contracts";
import type { AccountingPort, SoftwareLink } from "../../../adapters/accounting/port.js";
import { withTransaction } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import type { FilesPort } from "../../../ports/index.js";
import type { AccountingConnection } from "../adapters/connection-store.js";
import { insertItem, itemByKey, updateItem } from "../adapters/item-store.js";
import type { SettingRow } from "../adapters/setting-store.js";
import { markCodingsSynced } from "../adapters/coding-store.js";
import type { Subject } from "../adapters/subject-store.js";
import { planEntry } from "../domain/entry.js";
import { SENT_STATES, accountingDateOf, idempotencyKeyOf } from "../domain/rules.js";
import { attachDocuments } from "./attach.js";
import { notifySynced } from "./notify.js";

export interface PushDeps {
  db: CoreDatabase;
  port: AccountingPort;
  files: FilesPort;
  now: string;
}

export interface PushOptions {
  runId: string | null;
  by: string | null;
  /** A person asked (Sync all, Sync selected, Retry): a failed item is tried again. The nightly run leaves it (section 7). */
  byPerson: boolean;
  lockDate: string | null;
  counterRef: string | null;
}

export type PushOutcome = "synced" | "failed" | "skipped" | "off" | "already" | "held";

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Pushes one subject to one connection, never twice ("A synced item is never sent twice", SYNC-HR-01):
 * 1. in one transaction, the item of the idempotency key is locked; a sent item stops here; else it becomes `queued`
 *    with attempts + 1, COMMITTED before the software is called;
 * 2. an item tried before (attempts > 1) may already be in the software (the service stopped after it wrote): the entry
 *    is looked up by its tramp reference first, and linked when found;
 * 3. otherwise the entry is pushed, its files attached, and item and codings become `synced` in one transaction.
 */
export async function pushSubject(d: PushDeps, conn: AccountingConnection, link: SoftwareLink, subject: Subject, setting: SettingRow, o: PushOptions): Promise<PushOutcome> {
  const { accountingDate, movedFromDate } = accountingDateOf(subject.date, o.lockDate);
  const plan = planEntry(subject, setting, accountingDate, o.counterRef);
  const key = idempotencyKeyOf(subject.kind, subject.movementId, "push", conn.id);
  const amount = { cents: subject.amountCents, currency: subject.currency as V2.Money["currency"] };

  const claimed = await withTransaction(d.db, async (tx) => {
    // The key's lock FIRST: with no row yet, two workers would each find none and each insert (no unique key on it).
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext('sync_item:' || $1))`, [key]);
    const item = await itemByKey(tx, subject.organisationId, key, true);
    if (item && (SENT_STATES as readonly string[]).includes(item.state)) return { outcome: "already" as const };
    if (item && item.state === "failed" && !o.byPerson) return { outcome: "held" as const };
    if (plan.kind === "off") return { outcome: "off" as const };
    const base = { run_id: o.runId, accounting_date: accountingDate, moved_from_date: movedFromDate, by: o.by, amount_cents: subject.amountCents };
    if (plan.kind === "skip") {
      if (item) await updateItem(tx, item.id, { ...base, state: "skipped", error_message: plan.reason });
      else await insertItem(tx, { ...newItem(), state: "skipped", errorMessage: plan.reason, attempts: 0 });
      return { outcome: "skipped" as const };
    }
    if (item) {
      const attempts = (item.attempts ?? 0) + 1;
      await updateItem(tx, item.id, { ...base, state: "queued", error_message: null, attempts });
      return { outcome: "go" as const, itemId: item.id, attempts };
    }
    return { outcome: "go" as const, itemId: await insertItem(tx, { ...newItem(), state: "queued", errorMessage: null, attempts: 1 }), attempts: 1 };
  });
  if (claimed.outcome !== "go" || plan.kind !== "entry") return claimed.outcome === "go" ? "skipped" : claimed.outcome;

  let remote: { remoteId: string; remoteLink: string | null };
  let note: string | null = null;
  try {
    const found = claimed.attempts > 1 ? await d.port.findEntry(link, plan.entry.reference) : null;
    if (found) {
      remote = found;
    } else {
      remote = await d.port.pushEntry(link, plan.entry);
      if (setting.sendFiles) note = await attachDocuments(d.db.pool, d.files, d.port, link, subject.entityId, subject.movementId, remote.remoteId);
    }
  } catch (error) {
    await updateItem(d.db.pool, claimed.itemId, { state: "failed", error_message: messageOf(error) });
    return "failed";
  }
  await withTransaction(d.db, async (tx) => {
    await updateItem(tx, claimed.itemId, { state: "synced", remote_id: remote.remoteId, remote_link: remote.remoteLink, synced_at: d.now, error_message: note });
    await markCodingsSynced(tx, subject.codingIds, "port", remote.remoteId, d.now);
  });
  await notifySynced(d.db, {
    organisationId: subject.organisationId, entityId: subject.entityId, personId: o.by, syncItemId: claimed.itemId, subjectType: subject.kind, subjectId: subject.movementId, connectionId: conn.id, at: d.now,
  });
  return "synced";

  function newItem() {
    return {
      organisationId: subject.organisationId, entityId: subject.entityId, subjectType: subject.kind, subjectId: subject.movementId, writtenByArea: "sync" as const,
      connectionId: conn.id, runId: o.runId, operation: "push" as const, idempotencyKey: key, accountingDate, movedFromDate, amount, by: o.by,
    };
  }
}
