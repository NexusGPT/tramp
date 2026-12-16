import { newId } from "../../../core/index.js";
import type { Q } from "../domain/subjects.js";

/**
 * Every person who wrote a policy version: its first writer (approval_policy_version.written_by), and each person who
 * later edited the draft or sent it for review, one event-log row each (`approvals.version_written`, record = the
 * version id). A review is refused to any of them (approvals.md: nobody reviews their own change).
 */
export async function noteWriter(db: Q, input: { organisationId: string; versionId: string; personId: string; at: string; what: "edited" | "sent_for_review" }): Promise<void> {
  await db.query(`INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at, detail) VALUES ($1, $2, $3, 'approvals.version_written', $4, $5, $6)`, [
    newId("event_log"), input.organisationId, input.personId, input.versionId, input.at, JSON.stringify({ what: input.what }),
  ]);
}

export async function writersOf(db: Q, input: { organisationId: string; versionId: string; firstWriter: string }): Promise<Set<string>> {
  const r = await db.query<{ person_id: string }>(
    `SELECT DISTINCT person_id FROM event_log WHERE organisation_id = $1 AND action = 'approvals.version_written' AND record_id = $2 AND person_id IS NOT NULL`,
    [input.organisationId, input.versionId],
  );
  return new Set([input.firstWriter, ...r.rows.map((x) => x.person_id)]);
}
