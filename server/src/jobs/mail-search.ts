import { createHash } from "node:crypto";
import { MATCHING_RUN_DAYS, ReadValues } from "@tramp/contracts";
import { documentFileKey } from "../adapters/files/index.js";
import { addDays } from "../domain/chase/index.js";
import { brusselsDate } from "../ports/clock.js";
import { runMatching } from "../usecases/run-matching.js";
import type { JobContext, RunTime } from "./context.js";
import { jobEvent, messageOf } from "./context.js";
import { notifyOpened } from "./opened.js";

/** The same mail attachment always gets the same document id, so a second search never stores it twice. */
export function mailDocumentId(entityId: string, messageId: string, fileName: string): string {
  return `doc_${createHash("sha256").update(`${entityId}\n${messageId}\n${fileName}`).digest("hex").slice(0, 24)}`;
}

/**
 * job.mailSearch (C24: every 60 minutes): each connected mailbox is searched for mail from the email domains of its
 * organisation's suppliers, since the day before its last good search (first search: C47 days back). Each file
 * attached is read by the reader and stored as a document (source mailbox); then the entity's matching run pairs
 * it. The search only READS: it never sends mail. A file the reader could not read is left for the next search
 * (no record is made) and the mailbox keeps its last read time. One event row per mailbox per search.
 */
export async function mailSearch(job: JobContext, time: RunTime): Promise<{ added: number }> {
  const links = await job.db.pool.query<{ id: string; entity_id: string; organisation_id: string; mailbox: string; last_read_at: Date | null }>(
    `SELECT c.id, c.entity_id, e.organisation_id, e.mailbox, c.last_read_at
       FROM connection c JOIN entity e ON e.id = c.entity_id
      WHERE c.kind = 'mailbox' AND c.state IN ('connected', 'ends_soon') AND e.mailbox IS NOT NULL ORDER BY c.id`,
  );
  let total = 0;
  for (const link of links.rows) {
    const event = { organisationId: link.organisation_id, action: "job.mailSearch", recordId: link.id, at: time.now };
    try {
      const domains = await job.db.pool.query<{ domain: string }>(
        `SELECT DISTINCT d AS domain FROM supplier s, unnest(s.email_domains) d WHERE s.organisation_id = $1 ORDER BY d`,
        [link.organisation_id],
      );
      const since = link.last_read_at === null ? addDays(time.today, -MATCHING_RUN_DAYS) : addDays(brusselsDate(link.last_read_at), -1);
      let found = 0;
      let added = 0;
      let unread = 0;
      for (const { domain } of domains.rows) {
        let mails: Awaited<ReturnType<typeof job.ports.mail.searchBySupplierDomain>>;
        try {
          mails = await job.ports.mail.searchBySupplierDomain({ mailbox: link.mailbox, domain, since });
        } catch (error) {
          // one supplier's domain the mailbox refuses must not stop the search of the others
          unread += 1;
          job.log("error", "job.mailSearch.domain_failed", { connectionId: link.id, domain, error: messageOf(error) });
          continue;
        }
        for (const mail of mails) {
          for (const file of mail.attachments) {
            found += 1;
            const id = mailDocumentId(link.entity_id, mail.messageId, file.fileName);
            const known = await job.db.pool.query(`SELECT 1 FROM document WHERE id = $1 AND entity_id = $2`, [id, link.entity_id]);
            if ((known.rowCount ?? 0) > 0) continue;
            let read: ReadValues;
            try {
              read = ReadValues.parse(await job.ports.reader.read({ kind: "document", bytes: file.bytes, contentType: file.contentType, fileName: file.fileName }));
            } catch (error) {
              unread += 1;
              job.log("error", "job.mailSearch.read_failed", { connectionId: link.id, messageId: mail.messageId, fileName: file.fileName, error: messageOf(error) });
              continue;
            }
            const key = documentFileKey(link.entity_id, id, file.fileName);
            await job.ports.files.put({ key, bytes: file.bytes, contentType: file.contentType });
            const ins = await job.db.pool.query(
              `INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, read, created_by, created_at)
               VALUES ($1, $2, $3, $4, $5, 'mailbox', $6::jsonb, NULL, $7) ON CONFLICT (id) DO NOTHING`,
              [id, link.entity_id, key, file.fileName, file.contentType, JSON.stringify(read), time.now],
            );
            added += ins.rowCount ?? 0;
          }
        }
      }
      if (unread === 0) await job.db.pool.query(`UPDATE connection SET last_read_at = $3 WHERE id = $1 AND entity_id = $2`, [link.id, link.entity_id, time.now]);
      await jobEvent(job, { ...event, detail: { domains: domains.rows.length, since, found, added, unread } });
      if (added > 0) await notifyOpened(job, await runMatching(job, { entityId: link.entity_id, time }));
      total += added;
    } catch (error) {
      job.log("error", "job.mailSearch.failed", { connectionId: link.id, error: messageOf(error) });
      await jobEvent(job, { ...event, detail: { failed: messageOf(error) } });
    }
  }
  return { added: total };
}
