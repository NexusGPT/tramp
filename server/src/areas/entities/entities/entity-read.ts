import type pg from "pg";
import { z } from "zod";
import { notFound } from "../../../core/index.js";
import type { Session } from "../../../ports/index.js";
import { ENTITY_FIELDS } from "../columns.js";
import type { EntityField } from "../columns.js";
import { viewOf } from "./entity-view.js";
import type { EntityView } from "./entity-view.js";

/**
 * Reads entities as `to_jsonb(e)` (version 1 and 5.2 columns) with the facts that name the primary entity. Every read
 * is filtered on the session's organisation AND its entities: an entity outside the scope is not found, like a
 * missing one (rule 9).
 */
const SQL = `SELECT to_jsonb(e) AS raw,
  coalesce(
    (SELECT x.id FROM organisation o JOIN entity x ON x.id = o.primary_entity_id AND x.organisation_id = o.id WHERE o.id = e.organisation_id),
    (SELECT x.id FROM entity x WHERE x.organisation_id = e.organisation_id AND x.is_primary ORDER BY x.created_at, x.id LIMIT 1),
    (SELECT x.id FROM entity x WHERE x.organisation_id = e.organisation_id ORDER BY x.created_at, x.id LIMIT 1)) AS primary_id,
  (SELECT count(*)::int FROM person p WHERE p.organisation_id = e.organisation_id AND p.status <> 'removed'
     AND (p.whole_organisation OR EXISTS (SELECT 1 FROM person_entity pe WHERE pe.person_id = p.id AND pe.entity_id = e.id))) AS people_count,
  coalesce((SELECT jsonb_agg(jsonb_build_object('kind', c.kind, 'provider', c.provider, 'state', c.state) ORDER BY c.kind, c.id)
     FROM connection c WHERE c.entity_id = e.id), '[]'::jsonb) AS links
FROM entity e WHERE e.organisation_id = $1 AND e.id = ANY($2::text[]) ORDER BY e.created_at, e.id`;

const Result = z.object({
  raw: z.record(z.string(), z.unknown()),
  primary_id: z.string(),
  people_count: z.number().int(),
  links: z.array(z.object({ kind: z.string(), provider: z.string(), state: z.string() })),
});

type Db = Pick<pg.Pool, "query"> | pg.PoolClient;

export async function readEntities(db: Db, session: Session, ids: readonly string[] = session.entityIds): Promise<EntityView[]> {
  const inScope = ids.filter((id) => session.entityIds.includes(id));
  if (inScope.length === 0) return [];
  const r = await db.query(SQL, [session.organisationId, inScope]);
  return r.rows.map((row) => {
    const x = Result.parse(row);
    return viewOf(x.raw, { primaryId: x.primary_id, peopleCount: x.people_count, links: x.links });
  });
}

export async function readEntity(db: Db, session: Session, id: string): Promise<EntityView> {
  const [one] = await readEntities(db, session, [id]);
  if (one === undefined) throw notFound();
  return one;
}

/** The 5.2 fields a value was given for, as stored column names. */
export function columnsFor(fields: readonly EntityField[]): string[] {
  return fields.map((f) => ENTITY_FIELDS[f]);
}
