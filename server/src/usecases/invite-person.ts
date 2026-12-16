import { initialsOf, isLonePersonMode } from "@tramp/contracts";
import type { PersonStatus, PersonView, Role, SettingsApi } from "@tramp/contracts";
import type pg from "pg";
import type { z } from "zod";
import { accessOf, dbOf, newId, sessionOf, withTransaction } from "../core/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";
import { sendSignInCode } from "./request-code.js";

type Queryable = Pick<pg.Pool | pg.PoolClient, "query">;

export interface PersonRow {
  id: string;
  name: string;
  email: string;
  status: PersonStatus;
  role: Role;
  whole_organisation: boolean;
  job_title: string | null;
  entity_ids: string[];
}

/**
 * The people of ONE organisation (tenant-scoped in the query), with their entity links. Order: the people who can
 * approve first, read-only accountants last, then the order they joined, then name (the drawn People list).
 */
const PEOPLE_OF = `
  SELECT p.id, p.name, p.email, p.status, p.role, p.whole_organisation, p.job_title,
         coalesce(array_agg(pe.entity_id ORDER BY pe.entity_id) FILTER (WHERE pe.entity_id IS NOT NULL), '{}') AS entity_ids
  FROM person p LEFT JOIN person_entity pe ON pe.person_id = p.id AND pe.organisation_id = p.organisation_id
  WHERE p.organisation_id = $1
  GROUP BY p.id
  ORDER BY (p.role = 'accountant'), p.created_at, p.name, p.id`;

export async function peopleOf(q: Queryable, organisationId: string): Promise<PersonRow[]> {
  return (await q.query<PersonRow>(PEOPLE_OF, [organisationId])).rows;
}

export function personViewOf(row: PersonRow): PersonView {
  return {
    id: row.id,
    name: row.name,
    initials: initialsOf(row.name),
    email: row.email,
    status: row.status,
    access: accessOf(row, row.entity_ids),
    jobTitle: row.job_title,
  };
}

/** Lone mode from the stored people, computed now (an invited person does not count until they sign in). */
export function loneModeOf(people: readonly PersonRow[]): boolean {
  return isLonePersonMode(people.map((p) => ({ status: p.status, access: accessOf(p, []) })));
}

/** GET /v1/people: The people of the organisation, with role and scope. Every role reads it; removed people are left out. */
export async function listPeople(ctx: UseCaseContext, _input: RouteInput<undefined, undefined, undefined>): Promise<z.infer<typeof SettingsApi.PeopleResponse>> {
  const people = await peopleOf(dbOf(ctx).pool, sessionOf(ctx).organisationId);
  return { people: people.filter((p) => p.status !== "removed").map(personViewOf), loneMode: loneModeOf(people) };
}

type InviteBody = z.infer<typeof SettingsApi.InvitePersonBody>;

/** Writes the invited person (new row, or a refreshed invited/removed row of the same email). Returns the id. */
async function saveInvite(client: pg.PoolClient, organisationId: string, b: InviteBody, now: string): Promise<string> {
  const email = b.email.trim();
  const existing = (
    await client.query<{ id: string; status: PersonStatus }>(`SELECT id, status FROM person WHERE organisation_id = $1 AND lower(email) = lower($2) FOR UPDATE`, [organisationId, email])
  ).rows[0];
  if (existing?.status === "active") throw new ApiFailure("conflict", "this email already has access to the organisation");
  const id = existing?.id ?? newId("person");
  const whole = b.access.scope.kind === "organisation";
  const values = [id, organisationId, b.name.trim(), b.access.role, whole, b.jobTitle];
  if (existing) {
    await client.query(`UPDATE person SET name = $3, role = $4, whole_organisation = $5, job_title = $6, status = 'invited' WHERE id = $1 AND organisation_id = $2`, values);
    await client.query(`DELETE FROM person_entity WHERE person_id = $1 AND organisation_id = $2`, [id, organisationId]);
  } else {
    await client.query(
      `INSERT INTO person (id, organisation_id, name, role, whole_organisation, job_title, email, status, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, 'invited', $8)`,
      [...values, email, now],
    );
  }
  const scope = b.access.scope;
  const entityIds = scope.kind === "entities" ? [...new Set(scope.entityIds)] : [];
  // the (entity_id, organisation_id) foreign key refuses an entity of another organisation
  if (entityIds.length > 0) {
    await client.query(`INSERT INTO person_entity (person_id, entity_id, organisation_id) SELECT $1, unnest($2::text[]), $3`, [id, entityIds, organisationId]);
  }
  return id;
}

const isUniqueViolation = (e: unknown): boolean => typeof e === "object" && e !== null && (e as { code?: unknown }).code === "23505";

/**
 * POST /v1/people: Invite a person with a role and a scope; one code mail goes out. Only a finance lead, or the
 * lone approver, gets here (route action invite_person, server-core). The row is saved BEFORE the mail: a failed
 * send answers upstream_down and leaves the person invited, so inviting the same email again sends a new code.
 * The code is api-auth's sign-in code (sendSignInCode stores it, then mails it): openSession accepts it. A code
 * mailed under 60 s ago is held (no second mail, that code still works); a locked address (5 wrong codes) gets
 * no mail until the lock ends. In both cases the invite itself stands and the person may ask for a code later.
 */
export async function invitePerson(ctx: UseCaseContext, input: RouteInput<undefined, undefined, InviteBody>): Promise<z.infer<typeof SettingsApi.PersonResponse>> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const personId = await withTransaction(db, (client) => saveInvite(client, session.organisationId, input.body, ctx.ports.clock.now())).catch((e: unknown) => {
    if (isUniqueViolation(e)) throw new ApiFailure("conflict", "this email was invited in the meantime");
    throw e;
  });
  const organisation = (await db.pool.query<{ name: string }>(`SELECT name FROM organisation WHERE id = $1`, [session.organisationId])).rows[0];
  await sendSignInCode(db, ctx.ports, { email: input.body.email, purpose: "invite", organisationName: organisation?.name ?? null }).catch((e: unknown) => {
    if (e instanceof ApiFailure && e.code === "not_allowed") return "held";
    throw e;
  });
  const people = await peopleOf(db.pool, session.organisationId);
  const person = people.find((p) => p.id === personId);
  if (!person) throw new ApiFailure("internal", `invitePerson: the saved person ${personId} was not read back`);
  return { person: personViewOf(person), loneMode: loneModeOf(people) };
}
