import { addDays } from "../../../domain/chase/index.js";
import type { JobContext, RunTime } from "../../../jobs/context.js";
import { jobEvent, messageOf } from "../../../jobs/context.js";
import { brusselsDate } from "../../../ports/clock.js";
import { ApiFailure } from "../../../ports/index.js";
import { MAILBOX_BACKFILL_DAYS, SENDER_CHECKED } from "../constants.js";
import type { Purpose, Route } from "../constants.js";
import { bareAddress, reachesAddress } from "../domain/address.js";
import { senderVerdict } from "../domain/sender.js";
import { intakeHandlerOf } from "../handlers.js";
import { intakeMailSource } from "../mail-source.js";
import { intakeSql } from "../store.js";
import { takeIntakeMail } from "./take-intake-mail.js";
import type { ReadAddress } from "./take-intake-mail.js";

interface AddressRow { id: string; organisation_id: string; entity_id: string | null; purpose: Purpose; address: string; connection_id: string; route: Route; route_value: string | null; last_seen_at: Date | null; created_by: string; mailbox: string }

/**
 * job intake.readMail (EXT-22, C24: every 60 minutes, safe to run twice). For each intake address that is not stopped,
 * on a mailbox link that is connected: asks the intake source for the mail that reached it since the day before its
 * last email (first read: MAILBOX_BACKFILL_DAYS back, or the link's own look-back), checks each email reached the
 * address, then logs it once and hands it to its purpose. A receipts or pay-backs email from an unknown or
 * unauthenticated sender is logged refused and handed to nobody (H2). One address the mailbox refuses never stops the
 * others; one event row per address read.
 */
export async function readIntakeMail(job: JobContext, time: RunTime): Promise<Record<string, number | string>> {
  let rows: AddressRow[];
  try {
    rows = await intakeSql(job.db.pool)<AddressRow>(
      `SELECT a.id, a.organisation_id, a.entity_id, a.purpose, a.address, a.connection_id, a.route, a.route_value, a.last_seen_at, a.created_by, e.mailbox
         FROM intake_address a JOIN connection c ON c.id = a.connection_id JOIN entity e ON e.id = c.entity_id AND e.organisation_id = a.organisation_id
        WHERE a.state <> 'stopped' AND c.kind = 'mailbox' AND c.state IN ('connected', 'ends_soon') AND e.mailbox IS NOT NULL ORDER BY a.id`,
      [],
    );
  } catch (error) {
    // intakeSql turned a missing table of this area into 501 not_built naming it: the run reads nothing and says why.
    if (!(error instanceof ApiFailure && error.code === "not_built")) throw error;
    job.log("warn", "intake.readMail.store_missing", { error: messageOf(error) });
    return { skipped: error.message };
  }
  const totals = { addresses: rows.length, logged: 0, refused: 0, waiting: 0, failed: 0 };
  const source = intakeMailSource();
  for (const row of rows) {
    const address: ReadAddress = { id: row.id, organisationId: row.organisation_id, entityId: row.entity_id, purpose: row.purpose, address: row.address, connectionId: row.connection_id, route: row.route, routeValue: row.route_value, createdBy: row.created_by };
    const since = row.last_seen_at === null ? addDays(time.today, -(await backfillDays(job, row.connection_id))) : addDays(brusselsDate(row.last_seen_at), -1);
    const detail = { found: 0, logged: 0, refused: 0, waiting: 0, failed: "" };
    try {
      const mails = (await source.execute({ mailbox: row.mailbox, route: row.route, routeValue: row.route_value, address: row.address, since })).filter((m) => reachesAddress(m, address));
      const known = SENDER_CHECKED.includes(row.purpose) ? await knownSenders(job, row.organisation_id) : new Set<string>();
      for (const mail of [...mails].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))) {
        detail.found += 1;
        const verdict = SENDER_CHECKED.includes(row.purpose) ? senderVerdict({ from: bareAddress(mail.from), knownAddresses: known, authenticationResults: mail.authenticationResults }) : "accepted";
        const refused = verdict === "accepted" ? null : { outcome: verdict, reason: null, billIds: [], madeIds: [], skippedFiles: null, replyState: "none" as const };
        const taken = await takeIntakeMail(job, { address, mail, now: time.now, refused, handler: refused === null ? intakeHandlerOf(row.purpose) : null });
        if (taken === "logged" && refused !== null) detail.refused += 1;
        else if (taken === "logged") detail.logged += 1;
        else if (taken === "not_now") detail.waiting += 1;
      }
    } catch (error) {
      detail.failed = messageOf(error);
      totals.failed += 1;
      job.log("error", "intake.readMail.address_failed", { intakeAddressId: row.id, error: detail.failed });
    }
    totals.logged += detail.logged;
    totals.refused += detail.refused;
    totals.waiting += detail.waiting;
    await jobEvent(job, { organisationId: row.organisation_id, action: "job.intakeReadMail", recordId: row.id, at: time.now, detail });
  }
  return totals;
}

/** The addresses a receipts or pay-backs email may come from: each active person's tramp email and their verified sender addresses (notifications.md `sender_address`). */
async function knownSenders(job: JobContext, organisationId: string): Promise<Set<string>> {
  const rows = await job.db.pool.query<{ email: string }>(
    `SELECT lower(email) AS email FROM person WHERE organisation_id = $1 AND status = 'active'
     UNION SELECT lower(s.email) FROM sender_address s JOIN person p ON p.id = s.person_id AND p.organisation_id = s.organisation_id
      WHERE s.organisation_id = $1 AND s.verified_at IS NOT NULL AND p.status = 'active'`,
    [organisationId],
  );
  return new Set(rows.rows.map((r) => r.email));
}

/** The first read's look-back of one link: its `mail_reading` row, else the default. 0003 has no mail_reading table yet: the default, never a stopped job. */
async function backfillDays(job: JobContext, connectionId: string): Promise<number> {
  try {
    const rows = await intakeSql(job.db.pool)<{ d: string }>(`SELECT backfill_days::text AS d FROM mail_reading WHERE connection_id = $1`, [connectionId]);
    return rows[0] === undefined ? MAILBOX_BACKFILL_DAYS : Number(rows[0].d);
  } catch (error) {
    if (error instanceof ApiFailure && error.code === "not_built") return MAILBOX_BACKFILL_DAYS;
    throw error;
  }
}
