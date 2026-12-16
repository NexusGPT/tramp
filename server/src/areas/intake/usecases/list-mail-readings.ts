import type { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import type { ListReadingsQuery } from "../bodies.js";
import { intakeSql } from "../store.js";
import { READING_SELECT, readingView } from "./reading-view.js";
import type { ReadingRow } from "./reading-view.js";

/**
 * GET /v1/mail-readings (W3): every mailbox link in scope with its reading settings. A person's own mailbox link
 * (reach `person`) is never listed to anyone but its person: the others see a count only (H7).
 */
export async function listMailReadings(ctx: UseCaseContext, query: z.infer<typeof ListReadingsQuery>) {
  const session = sessionOf(ctx);
  const rows = await intakeSql(dbOf(ctx).pool)<ReadingRow>(
    `${READING_SELECT} WHERE e.organisation_id = $1 AND c.kind = 'mailbox' AND c.entity_id = ANY($2::text[]) AND ($3::text IS NULL OR c.entity_id = $3) ORDER BY c.entity_id, c.id`,
    [session.organisationId, session.entityIds, query.entityId ?? null],
  );
  const shown = rows.filter((r) => r.reach !== "person" || r.person_id === session.personId);
  return { items: shown.map(readingView), personalLinks: rows.filter((r) => r.reach === "person").length };
}
