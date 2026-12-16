import type pg from "pg";

type Db = pg.Pool | pg.PoolClient;

/** A person as this area reads it: version 1's columns and the version 2 columns of migration 0004. */
export interface PersonRow {
  id: string;
  organisationId: string;
  name: string;
  email: string;
  status: string;
  v1Role: string;
  wholeOrganisation: boolean;
  entityIds: string[];
  baseRoleId: string | null;
  reportsTo: string | null;
  externalFirm: string | null;
  departmentId: string | null;
  locationId: string | null;
  endsOn: string | null;
  owner: boolean;
  inviteScheduledOn: string | null;
  addOns: Array<{ roleId: string; entityIds: string[] | null }>;
}

/** ends_on is a date: read as text, never through a JavaScript Date (which shifts it to the machine's time zone). */
const V2_SELECT = `p.base_role_id, p.reports_to, p.external_firm, p.department_id, p.location_id, to_char(p.ends_on, 'YYYY-MM-DD') AS ends_on, p.owner, to_char(p.invite_scheduled_on, 'YYYY-MM-DD') AS invite_scheduled_on`;

interface Raw {
  id: string; organisation_id: string; name: string; email: string; status: string; role: string; whole_organisation: boolean;
  entity_ids: string[] | null; base_role_id: string | null; reports_to: string | null; external_firm: string | null;
  department_id: string | null; location_id: string | null; ends_on: string | null; owner: boolean | null; invite_scheduled_on: string | null;
}

/** People of one organisation (all, or the ids given), every query filtered on the organisation. */
export async function readPeople(db: pg.Pool, organisationId: string, ids: string[] | null): Promise<PersonRow[]> {
  const q = `SELECT p.id, p.organisation_id, p.name, p.email, p.status, p.role, p.whole_organisation, ${V2_SELECT},
      (SELECT array_agg(pe.entity_id ORDER BY pe.entity_id) FROM person_entity pe WHERE pe.person_id = p.id) AS entity_ids
    FROM person p WHERE p.organisation_id = $1 AND ($2::text[] IS NULL OR p.id = ANY($2::text[])) ORDER BY p.name, p.id`;
  const rows = (await db.query<Raw>(q, [organisationId, ids])).rows;
  const links = (await db.query<{ person_id: string; role_id: string; entity_ids: string[] | null }>(`SELECT person_id, role_id, entity_ids FROM person_role WHERE organisation_id = $1`, [organisationId])).rows;
  return rows.map((r) => ({
    id: r.id, organisationId: r.organisation_id, name: r.name, email: r.email, status: r.status, v1Role: r.role, wholeOrganisation: r.whole_organisation,
    entityIds: r.entity_ids ?? [], baseRoleId: r.base_role_id, reportsTo: r.reports_to, externalFirm: r.external_firm, departmentId: r.department_id,
    locationId: r.location_id, endsOn: r.ends_on, owner: r.owner === true, inviteScheduledOn: r.invite_scheduled_on,
    addOns: links.filter((l) => l.person_id === r.id).map((l) => ({ roleId: l.role_id, entityIds: l.entity_ids })),
  }));
}

export async function readPerson(db: pg.Pool, organisationId: string, id: string): Promise<PersonRow | null> {
  return (await readPeople(db, organisationId, [id]))[0] ?? null;
}

/** Writes the given version 2 columns of one person (column names come from the callers' fixed lists, never from input). */
export async function writePersonColumns(db: Db, organisationId: string, id: string, values: Record<string, unknown>): Promise<void> {
  const keys = Object.keys(values);
  if (keys.length === 0) return;
  const set = keys.map((k, i) => `${k} = $${i + 3}`).join(", ");
  await db.query(`UPDATE person SET ${set} WHERE organisation_id = $1 AND id = $2`, [organisationId, id, ...keys.map((k) => values[k])]);
}

/** The add-on links of one person, replaced as a whole (table person_role). */
export async function replaceAddOns(db: Db, organisationId: string, personId: string, addOns: Array<{ roleId: string; entityIds: string[] | null }>): Promise<void> {
  await db.query(`DELETE FROM person_role WHERE organisation_id = $1 AND person_id = $2`, [organisationId, personId]);
  for (const a of addOns) {
    await db.query(`INSERT INTO person_role (organisation_id, person_id, role_id, entity_ids) VALUES ($1, $2, $3, $4)`, [organisationId, personId, a.roleId, a.entityIds]);
  }
}

/** Version 1's scope: whole organisation, or the person_entity links (docs/CONTRACT.md person). */
export async function writeScope(db: Db, organisationId: string, personId: string, entityIds: string[] | null): Promise<void> {
  await db.query(`DELETE FROM person_entity WHERE organisation_id = $1 AND person_id = $2`, [organisationId, personId]);
  await db.query(`UPDATE person SET whole_organisation = $3 WHERE organisation_id = $1 AND id = $2`, [organisationId, personId, entityIds === null]);
  for (const e of entityIds ?? []) {
    await db.query(`INSERT INTO person_entity (person_id, entity_id, organisation_id) VALUES ($1, $2, $3)`, [personId, e, organisationId]);
  }
}

/**
 * SEC-34 seam for the expenses, approvals and reports parts: does `managerId` manage `personId`, directly or up the
 * line of `reports_to`? (R13 keeps the line free of loops; the walk stops after the organisation's size anyway.)
 */
export async function managesPerson(db: pg.Pool, organisationId: string, managerId: string, personId: string): Promise<boolean> {
  if (managerId === personId) return false;
  const rows = (await db.query<{ id: string; reports_to: string | null }>(`SELECT id, reports_to FROM person WHERE organisation_id = $1`, [organisationId])).rows;
  const up = new Map(rows.map((r) => [r.id, r.reports_to]));
  let at = up.get(personId) ?? null;
  for (let steps = 0; at !== null && steps < rows.length; steps++) {
    if (at === managerId) return true;
    at = up.get(at) ?? null;
  }
  return false;
}

/**
 * svc-mobile-home's team (read_team): every person whose manager line (reports_to, up the line) reaches `managerId`.
 * A person with nobody reporting gets an empty list.
 */
export async function teamOf(db: pg.Pool, organisationId: string, managerId: string): Promise<string[]> {
  const rows = (await db.query<{ id: string }>(
    `WITH RECURSIVE line(id, depth) AS (
       SELECT id, 1 FROM person WHERE organisation_id = $1 AND reports_to = $2 AND status <> 'removed'
       UNION SELECT p.id, line.depth + 1 FROM person p JOIN line ON p.reports_to = line.id
       WHERE p.organisation_id = $1 AND p.status <> 'removed' AND line.depth < 50
     ) SELECT DISTINCT id FROM line WHERE id <> $2 ORDER BY id`,
    [organisationId, managerId],
  )).rows;
  return rows.map((r) => r.id);
}
