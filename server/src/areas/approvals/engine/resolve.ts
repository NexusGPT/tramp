import { areaPort } from "../../../ports/v2/index.js";
import { conditionHolds } from "../domain/rules.js";
import type { SubjectRow, Q } from "../domain/subjects.js";
import type { Approver, PolicyNode } from "../domain/tree.js";
import { mayApproveIn, type OrgPerson } from "../store/people.js";

/**
 * Who a node names, resolved at submission (APR-08): a person, a role, the requester's manager, the budget owner,
 * a people group. And whether a node applies to the subject (APR-17).
 */
export interface ResolveInput {
  db: Q;
  organisationId: string;
  row: SubjectRow;
  subjectType: string;
  people: readonly OrgPerson[];
}

/** The fields a condition reads: the subject's own fields, plus amount, entity, requester and its role. */
export function conditionFields(input: ResolveInput): Record<string, unknown> {
  const requester = input.people.find((p) => p.id === input.row.requesterId);
  return { ...input.row.fields, amount: input.row.amount, entity: input.row.entityId, requester: input.row.requesterId, requester_role: requester?.access.role ?? null };
}

export function nodeApplies(node: PolicyNode, input: ResolveInput): boolean {
  return node.condition === undefined || conditionHolds(node.condition, conditionFields(input));
}

async function one(a: Approver, input: ResolveInput): Promise<string[]> {
  const { db, organisationId, row, people } = input;
  switch (a.kind) {
    case "person":
      return people.some((p) => p.id === a.personId && p.status === "active") ? [a.personId] : [];
    case "role":
      return people.filter((p) => p.access.role === a.role && mayApproveIn(p, organisationId, row.entityId)).map((p) => p.id);
    case "manager": {
      // person.reports_to (0004): the requester's manager; none set → nobody here, so the fallback group takes it (APR-08).
      const r = await db.query<{ reports_to: string | null }>(`SELECT reports_to FROM person WHERE id = $1 AND organisation_id = $2`, [row.requesterId, organisationId]);
      const manager = r.rows[0]?.reports_to ?? null;
      return manager !== null && people.some((p) => p.id === manager && p.status === "active") ? [manager] : [];
    }
    case "budget_owner": {
      // svc-budgets' snapshot names the budget owners, nearest line first (501 until that part registers its port).
      const snap = await areaPort("budgets").snapshotFor({ subjectType: input.subjectType, subjectId: row.id, amount: row.amount ?? { cents: 0, currency: "EUR" }, at: new Date().toISOString() });
      return snap === null ? [] : snap.budgetOwners.filter((id) => people.some((p) => p.id === id && p.status === "active"));
    }
    case "group":
      return groupMembers(input, a.groupId);
  }
}

export async function namedBy(approvers: readonly Approver[], input: ResolveInput): Promise<string[]> {
  const out: string[] = [];
  for (const a of approvers) out.push(...(await one(a, input)));
  return [...new Set(out)];
}

/** The active members of a people group (group_person) who may approve in the subject's entity. */
async function groupMembers(input: ResolveInput, groupId: string): Promise<string[]> {
  const r = await input.db.query<{ person_id: string }>(`SELECT person_id FROM group_person WHERE group_id = $1 AND organisation_id = $2`, [groupId, input.organisationId]);
  const ids = new Set(r.rows.map((x) => x.person_id));
  return input.people.filter((p) => ids.has(p.id) && mayApproveIn(p, input.organisationId, input.row.entityId)).map((p) => p.id);
}

/**
 * Rule 15's fallback group: the group the approval settings name, else the entity's finance leads (the creator and
 * the requester are removed by eligibleFor).
 */
export async function fallbackGroup(input: ResolveInput): Promise<string[]> {
  const set = await input.db.query<{ fallback_group_id: string | null }>(`SELECT fallback_group_id FROM approval_settings WHERE organisation_id = $1`, [input.organisationId]);
  const groupId = set.rows[0]?.fallback_group_id ?? null;
  if (groupId !== null) return groupMembers(input, groupId);
  return input.people.filter((p) => p.access.role === "finance_lead" && mayApproveIn(p, input.organisationId, input.row.entityId)).map((p) => p.id);
}

/** today + n days on the calendar (YYYY-MM-DD). */
export function addDays(today: string, n: number): string {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
