import { APPROVER_ROLES, entitiesInScope } from "@tramp/contracts";
import { z } from "zod";
import { notFound } from "../../../core/index.js";
import type { Session, UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { areaId } from "../domain/constants.js";
import type { Q } from "../domain/subjects.js";
import { peopleOf } from "../store/people.js";
import { callOf, parsed, withTransaction } from "./common.js";
import { settingsOf } from "./settings.js";

/**
 * Out-of-office delegation (rule 13): the delegate is a person who may approve and whose scope covers the delegator's
 * (else invalid naming delegateId, HR-APR-09); both may act during the period; a delegate never approves their own
 * item (engine/decide.ts). One delegation per person at a time: a new one ends the earlier ones. "Follow my calendar"
 * is stored on the delegation (follow_calendar); the calendar job that reads it is the absences part's.
 */
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const SetBody = z
  .object({ delegateId: z.string().regex(/^per_[0-9a-z]{6,40}$/), startsOn: DAY, endsOn: DAY.nullable(), followCalendar: z.boolean().default(false) })
  .strict()
  .refine((b) => b.endsOn === null || b.endsOn >= b.startsOn, { message: "the end is before the start", path: ["endsOn"] });
const ListQuery = z.object({ personId: z.string().regex(/^per_[0-9a-z]{6,40}$/).optional() }).strict();
const COLS = `id, person_id AS "personId", delegate_id AS "delegateId", to_char(starts_on, 'YYYY-MM-DD') AS "startsOn", to_char(ends_on, 'YYYY-MM-DD') AS "endsOn", source, state, set_by AS "setBy", follow_calendar AS "followCalendar"`;
type Delegation = { id: string; personId: string; delegateId: string; startsOn: string; endsOn: string | null; source: string; state: string; setBy: string | null; followCalendar: boolean };

const stateFor = (startsOn: string, endsOn: string | null, today: string) => (endsOn !== null && endsOn < today ? "inactive" : startsOn <= today ? "active" : "scheduled");

async function one(db: Q, session: Session, id: string): Promise<Delegation> {
  const r = await db.query<Delegation>(`SELECT ${COLS} FROM delegation WHERE id = $1 AND organisation_id = $2`, [id, session.organisationId]);
  const d = r.rows[0];
  if (d === undefined) throw notFound();
  return d;
}

/**
 * W8 "Delegation is set by each person" or "by admins only" (approval_settings.delegation_managed_by): admins only →
 * a finance lead sets anyone's; each person → a person sets their own, a finance lead anyone's.
 */
async function mayManage(db: Q, session: Session, personId: string): Promise<void> {
  if (session.access.role === "finance_lead") return;
  const { delegationManagedBy } = await settingsOf(db, session.organisationId);
  if (delegationManagedBy === "admins") throw new ApiFailure("not_allowed", "in this organisation only admins set delegations");
  if (personId !== session.personId) throw new ApiFailure("not_allowed", "each person sets their own delegation; a finance lead sets anyone's");
}

export async function setDelegation(ctx: UseCaseContext, personId: string, rawBody: unknown): Promise<{ id: string; delegation: Delegation }> {
  const b = parsed(SetBody, rawBody, "body");
  const { session, db, today } = callOf(ctx);
  await mayManage(db.pool, session, personId);
  const people = await peopleOf(db.pool, session.organisationId);
  const delegator = people.find((p) => p.id === personId);
  const delegate = people.find((p) => p.id === b.delegateId);
  if (delegator === undefined) throw notFound();
  const refuse = (problem: string) => new ApiFailure("invalid", `delegateId: ${problem}`, { fields: [{ path: "/body/delegateId", problem }] });
  if (delegate === undefined || delegate.id === delegator.id) throw refuse("the delegate is another person of the organisation");
  if (delegate.status !== "active" || !APPROVER_ROLES[delegate.access.role]) throw refuse("the delegate must be an active person who may approve (not an accountant, a guest or a group)");
  const entities = (await db.pool.query<{ id: string }>(`SELECT id FROM entity WHERE organisation_id = $1`, [session.organisationId])).rows.map((r) => ({ id: r.id, organisationId: session.organisationId }));
  const covered = new Set(entitiesInScope(delegate, entities));
  if (!entitiesInScope(delegator, entities).every((e) => covered.has(e))) throw refuse("the delegate's scope must cover every entity of the person they act for");
  const id = areaId("delegation");
  await withTransaction(db, async (client) => {
    await client.query(`UPDATE delegation SET state = 'inactive' WHERE organisation_id = $1 AND person_id = $2 AND state IN ('active', 'scheduled')`, [session.organisationId, personId]);
    await client.query(
      `INSERT INTO delegation (id, organisation_id, person_id, delegate_id, starts_on, ends_on, source, state, set_by, follow_calendar) VALUES ($1, $2, $3, $4, $5, $6, 'person', $7, $8, $9)`,
      [id, session.organisationId, personId, b.delegateId, b.startsOn, b.endsOn, stateFor(b.startsOn, b.endsOn, today), session.personId, b.followCalendar],
    );
  });
  return { id, delegation: await one(db.pool, session, id) };
}

export async function listDelegations(ctx: UseCaseContext, rawQuery: unknown): Promise<{ items: Delegation[] }> {
  const q = parsed(ListQuery, rawQuery, "query");
  const { session, db } = callOf(ctx);
  const r = await db.pool.query<Delegation>(
    `SELECT ${COLS} FROM delegation WHERE organisation_id = $1 AND ($2::text IS NULL OR person_id = $2 OR delegate_id = $2) ORDER BY starts_on DESC, id`,
    [session.organisationId, q.personId ?? null],
  );
  return { items: r.rows };
}

/** endDelegation, skipDelegation, unskipDelegation. */
export async function changeDelegation(ctx: UseCaseContext, delegationId: string, act: "end" | "skip" | "unskip"): Promise<{ id: string; delegation: Delegation }> {
  const { session, db, today } = callOf(ctx);
  const d = await one(db.pool, session, delegationId);
  await mayManage(db.pool, session, d.personId);
  if (act === "skip" && d.state !== "scheduled" && d.state !== "active") throw new ApiFailure("conflict", `this delegation is ${d.state}`);
  if (act === "unskip" && d.state !== "skipped") throw new ApiFailure("conflict", `this delegation is ${d.state}, not skipped`);
  const state = act === "end" ? "inactive" : act === "skip" ? "skipped" : stateFor(d.startsOn, d.endsOn, today);
  const endsOn = act === "end" && (d.endsOn === null || d.endsOn > today) ? today : d.endsOn;
  await db.pool.query(`UPDATE delegation SET state = $2, ends_on = $3 WHERE id = $1`, [delegationId, state, endsOn]);
  return { id: delegationId, delegation: await one(db.pool, session, delegationId) };
}
