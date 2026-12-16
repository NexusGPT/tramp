import { ApiFailure, type Session } from "../../../ports/index.js";
import type { ReportSpending } from "../adapters/team-pg.js";

/**
 * GET /v1/team/spending (getTeamSpending, APP-17): this month's spending of the people who report to the caller,
 * per person and per category, with their waiting items. A person with nobody reporting to them is refused
 * (not_allowed, "no reports"); a finance lead with no reports gets an empty list. Never a person who does not
 * report to the caller (high-risk row 11).
 */
export async function getTeamSpending(session: Session, month: string, read: (q: { managerId: string; organisationId: string; entityIds: readonly string[]; month: string }) => Promise<ReportSpending[]>): Promise<{ month: string; reports: ReportSpending[] }> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ApiFailure("invalid", "month must be YYYY-MM", { fields: [{ path: "/month", problem: "YYYY-MM" }] });
  const reports = await read({ managerId: session.personId, organisationId: session.organisationId, entityIds: session.entityIds, month });
  if (reports.length === 0 && session.access.role !== "finance_lead") throw new ApiFailure("not_allowed", "nobody reports to this person");
  return { month, reports };
}
