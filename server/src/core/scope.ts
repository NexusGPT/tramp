import type { Session } from "../ports/context.js";
import { ApiFailure } from "../ports/http.js";
import type { CoreDatabase } from "./database.js";

/** The ONE body of "not found", for a record that does not exist AND for one outside the person's scope. */
export const NOT_FOUND_MESSAGE = "no such record";
export function notFound(): ApiFailure {
  return new ApiFailure("not_found", NOT_FOUND_MESSAGE);
}

/**
 * How each record id a route TAKES (path, query or body, at any depth) is proven inside the caller's scope,
 * BEFORE the use case runs (docs/CONTRACT.md "## Errors": out of scope = not_found, the body of a missing record).
 * - "entity": the value is one of session.entityIds.
 * - a table with entity_id: the row exists with entity_id among session.entityIds (filtered in the query).
 * - a table with organisation_id: the row exists in the caller's organisation.
 * - "not_a_record": the key names no record of tramp (a phone's own id).
 * TOTAL over the id-shaped keys of the route table: server-core.spec.ts walks the contract's schemas and fails on a
 * key missing here, so a new route cannot take an id that nobody checks.
 */
export const INPUT_ID_RULES = {
  entityId: { kind: "entity" },
  entityIds: { kind: "entity" },
  movementId: { kind: "entity_table", table: "movement" },
  documentId: { kind: "entity_table", table: "document" },
  pairId: { kind: "entity_table", table: "pair" },
  duplicateId: { kind: "entity_table", table: "duplicate", prefixes: ["dup"] },
  billId: { kind: "entity_table", table: "bill" },
  connectionId: { kind: "entity_table", table: "connection" },
  personId: { kind: "organisation_table", table: "person" },
  supplierId: { kind: "organisation_table", table: "supplier" },
  deviceId: { kind: "not_a_record" },
} as const satisfies Record<string, { kind: "entity" | "not_a_record" } | { kind: "entity_table" | "organisation_table"; table: string; prefixes?: readonly string[] }>;
export type InputIdKey = keyof typeof INPUT_ID_RULES;

/**
 * A rule with `prefixes` covers only ids of those prefixes. A version 2 PATH id of the same name and another prefix
 * (e.g. {duplicateId} sdu_ of the supplier duplicates) goes to the resolver of its name and prefix instead; any other
 * place keeps the rule, so an uncovered id there is not found (fail closed).
 */
export function outsideRule(key: string, id: string): boolean {
  if (!isRuleKey(key)) return false;
  const rule = INPUT_ID_RULES[key];
  return "prefixes" in rule && !(rule.prefixes as readonly string[]).includes(id.slice(0, id.indexOf("_")));
}

const isRuleKey = (k: string): k is InputIdKey => Object.hasOwn(INPUT_ID_RULES, k);

/** Every (key, id) pair of the inputs whose key is in INPUT_ID_RULES, at any depth; arrays give one pair per item. */
export function collectInputIds(value: unknown, out: Array<{ key: InputIdKey; id: string }> = []): Array<{ key: InputIdKey; id: string }> {
  if (Array.isArray(value)) {
    for (const v of value) collectInputIds(v, out);
  } else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (isRuleKey(k)) {
        for (const id of Array.isArray(v) ? v : [v]) if (typeof id === "string") out.push({ key: k, id });
      } else {
        collectInputIds(v, out);
      }
    }
  }
  return out;
}

/** Throws not_found unless every id the call names is inside the session's scope. One query per record id; `resolved` ("key:id") are proven by their resolver. */
export async function requireInputsInScope(db: CoreDatabase, session: Session, inputs: unknown[], resolved: ReadonlySet<string> = new Set()): Promise<void> {
  const seen = new Set<string>(resolved);
  for (const { key, id } of inputs.flatMap((i) => collectInputIds(i))) {
    if (seen.has(`${key}:${id}`)) continue;
    seen.add(`${key}:${id}`);
    const rule = INPUT_ID_RULES[key];
    if (rule.kind === "not_a_record") continue;
    if (rule.kind === "entity") {
      if (!session.entityIds.includes(id)) throw notFound();
      continue;
    }
    // table names come from the constant table above, never from the request
    const found =
      rule.kind === "entity_table"
        ? await db.pool.query(`SELECT 1 FROM ${rule.table} WHERE id = $1 AND entity_id = ANY($2::text[])`, [id, session.entityIds])
        : await db.pool.query(`SELECT 1 FROM ${rule.table} WHERE id = $1 AND organisation_id = $2`, [id, session.organisationId]);
    if (found.rowCount === 0 && !(key === "connectionId" && (await organisationLevelConnection(db, session, id)))) throw notFound();
  }
}

const orgColumn = new WeakMap<object, Promise<boolean>>();
/**
 * An organisation-level connection (migration 0004: entity_id null, organisation_id set; an AI provider, a chat
 * workspace, SCIM) is in scope for a person who sees the whole organisation, never for one limited to entities.
 * A database at 0003 has no such connection (connection.organisation_id absent: checked once per pool).
 */
async function organisationLevelConnection(db: CoreDatabase, session: Session, id: string): Promise<boolean> {
  if (session.access.scope.kind !== "organisation") return false;
  let has = orgColumn.get(db.pool);
  if (has === undefined) {
    has = db.pool
      .query<{ n: string }>(`SELECT count(*) AS n FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'connection' AND column_name = 'organisation_id'`)
      .then((r) => Number(r.rows[0]?.n ?? 0) === 1);
    orgColumn.set(db.pool, has);
  }
  if (!(await has)) return false;
  const r = await db.pool.query(`SELECT 1 FROM connection WHERE id = $1 AND entity_id IS NULL AND organisation_id = $2`, [id, session.organisationId]);
  return (r.rowCount ?? 0) > 0;
}

/** For a use case: is this entity in the caller's scope? (Queries still filter on session.entityIds themselves.) */
export function requireEntityInScope(session: Session | null, entityId: string): void {
  if (session === null || !session.entityIds.includes(entityId)) throw notFound();
}
