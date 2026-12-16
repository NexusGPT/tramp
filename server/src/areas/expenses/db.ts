import type pg from "pg";
import type { Session } from "../../ports/index.js";

/** A pool or one transaction's client: both answer `query`. */
export type Db = Pick<pg.Pool, "query">;

/** True for a finance lead, an accountant, or the one approver of a lone organisation: they see every expense in scope. */
export function seesAll(session: Session): boolean {
  return session.loneMode || session.access.role === "finance_lead" || session.access.role === "accountant";
}

/**
 * The WHERE of an expense the session may read, on `e` (expense) joined to `m` (its movement). The entity is the
 * MOVEMENT's (the bank's fact), never a copy on the expense row; the organisation is the expense's. Parameters:
 * $org, $entities, $me, $all at the positions given.
 */
export function visibleSql(at: { org: number; entities: number; me: number; all: number }): string {
  return `e.organisation_id = $${at.org} AND m.entity_id = ANY($${at.entities}::text[]) AND ($${at.all}::boolean OR e.spender_person_id = $${at.me})`;
}
export function visibleArgs(session: Session): [string, string[], string, boolean] {
  return [session.organisationId, session.entityIds, session.personId, seesAll(session)];
}

/** Today plus `days` (YYYY-MM-DD, calendar days). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Text compared without case or accents ("Hôtel" and "hotel" are one word). */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
