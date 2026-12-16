import type pg from "pg";

type Db = Pick<pg.Pool | pg.PoolClient, "query">;

/** A version 1 table: its rows carry an entity, and the entity carries the organisation. */
const viaEntity = (table: string) => `SELECT e.organisation_id AS org, t.entity_id AS ent FROM ${table} t JOIN entity e ON e.id = t.entity_id WHERE t.id = $1`;
/** A version 2 table: its rows carry the organisation, and an entity when they belong to one. */
const ownColumns = (table: string) => `SELECT t.organisation_id AS org, t.entity_id AS ent FROM ${table} t WHERE t.id = $1`;
/** A table of the organisation as a whole: no entity. */
const organisationOnly = (table: string) => `SELECT t.organisation_id AS org, NULL::text AS ent FROM ${table} t WHERE t.id = $1`;
/** A line: its entity is its parent's. */
const viaParent = (table: string, parent: string, column: string) =>
  `SELECT t.organisation_id AS org, p.entity_id AS ent FROM ${table} t JOIN ${parent} p ON p.id = t.${column} WHERE t.id = $1`;

/**
 * Where each subject type a notice may name lives, read from the migrations on 16 Dec: the types of the notice
 * contract plus the subjects the calling parts send (an approval flow's subject, a coding line). A type missing
 * here, or an id its table does not hold, is refused: the caller's own entityId never stands in for it.
 */
const OWNER_SQL: Readonly<Record<string, string>> = {
  movement: viaEntity("movement"), document: viaEntity("document"), bill: viaEntity("bill"), payment_order: viaEntity("payment_order"),
  approval: viaEntity("approval"), outside_message: viaEntity("request"),
  pay_back: ownColumns("pay_back"), expense: ownColumns("expense"), trip: ownColumns("trip"), trip_segment: ownColumns("trip_segment"),
  purchase_order: ownColumns("purchase_order"), purchase_request: ownColumns("purchase_request"), budget_line: ownColumns("budget_line"),
  cash_account: ownColumns("cash_account"), contract: ownColumns("contract"), spend_limit: ownColumns("spend_limit"), comment: ownColumns("comment"),
  reconciliation: ownColumns("reconciliation"), invoice: ownColumns("invoice"), intake_mail: ownColumns("intake_mail"), ai_key: ownColumns("ai_key"),
  movement_line: viaParent("movement_line", "movement", "movement_id"), bill_line: viaParent("bill_line", "bill", "bill_id"),
  export_run: organisationOnly("export_run"), ai_spike: organisationOnly("ai_spike"), ai_limit_alert: organisationOnly("ai_limit_alert"),
  ai_briefing: organisationOnly("ai_briefing"), sign_in: organisationOnly("sign_in"), sign_in_approval: organisationOnly("sign_in_approval"), supplier: organisationOnly("supplier"), person: organisationOnly("person"),
  supplier_change: organisationOnly("supplier_change"), limit_increase: organisationOnly("limit_increase"), spend_program: organisationOnly("spend_program"),
  approval_matrix: organisationOnly("approval_matrix"), accounting_policy: organisationOnly("accounting_policy"),
};

export type SubjectOwner =
  | { kind: "none" }
  | { kind: "refused"; why: "unknown_type" | "not_found" }
  | { kind: "found"; organisationId: string; entityId: string | null };

/** Who owns a notice's subject: nobody (no subject id), refused (unknown type or id), or its organisation and entity. */
export async function subjectOwner(db: Db, q: { subjectType: string; subjectId: string | null }): Promise<SubjectOwner> {
  if (q.subjectId === null) return { kind: "none" };
  const sql = OWNER_SQL[q.subjectType];
  if (sql === undefined) return { kind: "refused", why: "unknown_type" };
  const row = (await db.query<{ org: string; ent: string | null }>(sql, [q.subjectId])).rows[0];
  return row === undefined ? { kind: "refused", why: "not_found" } : { kind: "found", organisationId: row.org, entityId: row.ent };
}
