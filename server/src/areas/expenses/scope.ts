import type { CoreDatabase } from "../../core/database.js";
import { registerScopeResolver } from "../../ports/v2/index.js";
import type { ScopeResolver } from "../../ports/v2/index.js";
import { seesAll } from "./db.js";
import { findExpense } from "./load.js";

/**
 * The scope resolvers of this area's path ids (server/src/ports/v2 seam 2). The core asks them BEFORE the right
 * check, so a record of another organisation, outside the caller's entities, or (for an expense) another person's
 * when the caller sees only their own answers 404 with the body of a missing record (EXP-H1).
 */
const isDb = (db: unknown): db is CoreDatabase => typeof db === "object" && db !== null && "pool" in db;
const shaped = (prefix: string, id: string): boolean => new RegExp(`^${prefix}_[0-9a-z]{6,40}$`).test(id);

const expense: ScopeResolver = async ({ id, session, db }) => isDb(db) && shaped("exp", id) && (await findExpense(db.pool, session, id)) !== null;

/** A record with organisation_id and entity_id columns, inside the session's entities. */
function entityRecord(table: "bank_card" | "comment" | "policy_check", prefix: string): ScopeResolver {
  return async ({ id, session, db }) => {
    if (!isDb(db) || !shaped(prefix, id)) return false;
    const r = await db.pool.query(`SELECT 1 FROM ${table} WHERE id = $1 AND organisation_id = $2 AND entity_id = ANY($3::text[])`, [id, session.organisationId, session.entityIds]);
    return r.rows.length > 0;
  };
}

/** A memo rule is its person's own: nobody else reaches it. */
const memoRule: ScopeResolver = async ({ id, session, db }) => {
  if (!isDb(db) || !shaped("mr", id)) return false;
  const r = await db.pool.query(`SELECT 1 FROM memo_rule WHERE id = $1 AND organisation_id = $2 AND person_id = $3`, [id, session.organisationId, session.personId]);
  return r.rows.length > 0;
};

/** A record about an expense (a policy check, a comment) is reached through that expense: the same reach as the expense's. */
function throughSubject(table: "policy_check" | "comment", prefix: string): ScopeResolver {
  return async (input) => {
    const inScope = await entityRecord(table, prefix)(input);
    if (!inScope || !isDb(input.db)) return false;
    const r = await input.db.pool.query<{ subject_id: string; subject_type: string | null }>(`SELECT subject_id, subject_type FROM ${table} WHERE id = $1`, [input.id]);
    const row = r.rows[0];
    if (row === undefined) return false;
    return row.subject_type !== "expense" || seesAll(input.session) || (await findExpense(input.db.pool, input.session, row.subject_id)) !== null;
  };
}

/** Each path name with the id prefix of this area's record: the registry keys on both (another area may use the name). */
const RESOLVERS: Array<[string, string, ScopeResolver]> = [
  ["expenseId", "exp", expense],
  ["cardId", "bc", entityRecord("bank_card", "bc")],
  ["commentId", "cmt", throughSubject("comment", "cmt")],
  ["memoRuleId", "mr", memoRule],
  ["policyCheckId", "pc", throughSubject("policy_check", "pc")],
];

let registered = false;
/** Registers this area's resolvers once per process; the route file calls it at every build of the app. */
export function registerExpenseScopes(): void {
  if (registered) return;
  registered = true;
  for (const [name, prefix, resolver] of RESOLVERS) registerScopeResolver(name, resolver, { prefixes: [prefix] });
}
