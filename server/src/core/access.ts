import { APPROVER_ROLES, Action, V2, can, entitiesInScope, isLonePersonMode } from "@tramp/contracts";
import type { Access, PersonStatus, Role, ScopedPerson } from "@tramp/contracts";
import type { Session } from "../ports/context.js";
import { ApiFailure } from "../ports/http.js";
import type { CoreDatabase } from "./database.js";

interface PersonRow {
  id: string;
  organisation_id: string;
  status: PersonStatus;
  role: Role;
  whole_organisation: boolean;
}

/** Role + whole_organisation + link rows (docs/CONTRACT.md "## Stores and columns", person) → the contract's Access. */
export function accessOf(row: Pick<PersonRow, "role" | "whole_organisation">, linkedEntityIds: string[]): Access {
  if (row.role === "finance_lead") return { role: "finance_lead", scope: { kind: "organisation" } };
  if (row.role === "accountant") return { role: "accountant", scope: { kind: "organisation" } };
  // A member with no link row sees nothing: entitiesInScope of an empty list is empty (never "everything").
  return row.whole_organisation ? { role: "member", scope: { kind: "organisation" } } : { role: "member", scope: { kind: "entities", entityIds: linkedEntityIds } };
}

/**
 * The person states that hold no session (security-roles.md R8, H4, SEC-48): the core answers 401 signed_out for any
 * call of theirs. A draft or an expired invite was never accepted; an inactive or removed person is gone.
 */
const NO_SESSION_STATES: readonly string[] = ["removed", "inactive", "draft", "invite_expired"];

/**
 * The Session of one call (server/src/ports/context.ts), computed fresh at every call and never stored:
 * - entityIds = entitiesInScope(person, the organisation's entities): THE list every query filters on;
 * - loneMode = isLonePersonMode(the organisation's people), so a second approver joining or leaving counts at once.
 * null: the person is gone or in a NO_SESSION_STATES state (the caller answers 401 signed_out).
 */
export async function loadSession(db: CoreDatabase, personId: string): Promise<{ session: Session; status: PersonStatus } | null> {
  const person = (
    await db.pool.query<PersonRow>(`SELECT id, organisation_id, status, role, whole_organisation FROM person WHERE id = $1`, [personId])
  ).rows[0];
  // H4 (security-roles.md R8): a removed, inactive, draft or expired-invite person has no session; a deactivated person's stop at once.
  if (!person || NO_SESSION_STATES.includes(person.status)) return null;
  const [links, entities, people] = await Promise.all([
    db.pool.query<{ entity_id: string }>(`SELECT entity_id FROM person_entity WHERE person_id = $1 AND organisation_id = $2 ORDER BY entity_id`, [
      person.id,
      person.organisation_id,
    ]),
    db.pool.query<{ id: string; organisation_id: string }>(`SELECT id, organisation_id FROM entity WHERE organisation_id = $1 ORDER BY created_at, id`, [
      person.organisation_id,
    ]),
    db.pool.query<Pick<PersonRow, "status" | "role" | "whole_organisation">>(
      `SELECT status, role, whole_organisation FROM person WHERE organisation_id = $1`,
      [person.organisation_id],
    ),
  ]);
  const access = accessOf(person, links.rows.map((l) => l.entity_id));
  const scoped: ScopedPerson = { id: person.id, organisationId: person.organisation_id, status: person.status, access };
  const session: Session = {
    personId: person.id,
    organisationId: person.organisation_id,
    access,
    loneMode: isLonePersonMode(people.rows.map((p) => ({ status: p.status, access: accessOf(p, []) }))),
    entityIds: entitiesInScope(scoped, entities.rows.map((e) => ({ id: e.id, organisationId: e.organisation_id }))),
  };
  for (const loader of rightsLoaders) callRights.set(session, { ...callRights.get(session), [loader.name]: await loader.load(db, session) });
  return { session, status: person.status };
}

/**
 * Rights a part reads from the database for ONE call (security-roles.md R3: the person's version 2 roles), loaded by
 * loadSession at every call and kept only on that call's Session object (a WeakMap: gone with the call). Nothing is
 * kept between calls, so a restart, a second server or a change written elsewhere is seen at the next call.
 */
export interface RightsLoader {
  name: string;
  load(db: CoreDatabase, session: Session): Promise<unknown>;
}
const rightsLoaders: RightsLoader[] = [];
const callRights = new WeakMap<Session, Record<string, unknown>>();

/** Registers a per-call rights loader; returns its unregister. */
export function registerRightsLoader(loader: RightsLoader): () => void {
  rightsLoaders.push(loader);
  return () => {
    const i = rightsLoaders.indexOf(loader);
    if (i >= 0) rightsLoaders.splice(i, 1);
  };
}

/** What the loader `name` read for this call's session; undefined when the session was not made by loadSession. */
export function callRightsOf(session: Session, name: string): unknown {
  return callRights.get(session)?.[name];
}

/**
 * A role policy: answers for one (session, status, action). security-roles.md owns roles; its part registers the
 * policy that reads each person's role and the role's actions. "abstain" passes the question on.
 */
export type RightDecision = "allow" | "deny" | "abstain";
export interface RolePolicy {
  name: string;
  /** Lower runs first; equal orders keep registration order. Default 0. Custom roles take a negative order, area defaults a positive one. */
  order?: number;
  decide(input: { session: Session; status: PersonStatus; action: string; loneMode: boolean }): RightDecision;
  /** When this policy allows: the companies it allows the action in (null = every company of the invite). core/entity-rights.ts. */
  entitiesFor?(input: { session: Session; status: PersonStatus; action: string }): readonly string[] | null;
}

const policies: RolePolicy[] = [];

/** Registers a role policy; returns its unregister. Policies are asked by `order`, then registration order; the first non-abstain wins. */
export function registerRolePolicy(policy: RolePolicy): () => void {
  const order = policy.order ?? 0;
  const at = policies.findIndex((p) => (p.order ?? 0) > order);
  if (at < 0) policies.push(policy);
  else policies.splice(at, 0, policy);
  return () => {
    const i = policies.indexOf(policy);
    if (i >= 0) policies.splice(i, 1);
  };
}

export function rolePolicies(): readonly RolePolicy[] {
  return [...policies];
}

/** What the core tells the right check about the call: does its METHOD write, and which operation is it. */
export interface CallFacts {
  write: boolean;
  operationId?: string | null;
}
/** Ending one's own sessions only takes access away: a person on hold may still sign out. */
const SIGN_OUT_OPERATIONS: readonly string[] = ["signOut", "signOutEverywhere"];

/**
 * The status rule of EVERY session call, with or without an action (core/hooks.ts runs it alone for a route whose
 * action is null): an active person goes on; a person on hold goes on only when `call.write` is false; anyone else,
 * or a call without `call`, is refused. Answers whether this is an on-hold read.
 */
export function requireCallStatus(session: Session, status: PersonStatus, call: CallFacts | undefined, action = "call this route"): boolean {
  const ownSignOut = typeof call?.operationId === "string" && SIGN_OUT_OPERATIONS.includes(call.operationId);
  const onHoldRead = (status as string) === "on_hold" && (call?.write === false || ownSignOut);
  if (status !== "active" && !onHoldRead) throw new ApiFailure("not_allowed", `the role ${session.access.role} may not ${action} (the person is not active)`);
  return onHoldRead;
}

/** With every policy abstaining: version 1's RIGHTS for a version 1 action, the narrow version 2 default otherwise. */
function defaultAllows(session: Session, status: PersonStatus, action: string): boolean {
  const v1 = Action.safeParse(action);
  if (v1.success) return can({ status, access: session.access }, v1.data, session.loneMode);
  if (session.loneMode && APPROVER_ROLES[session.access.role]) return true;
  return V2.v2DefaultAllows(session.access.role, action);
}

/**
 * The role check of the route table (`action`), BEFORE the use case. A person who is not active (an invited row that
 * never signed in) may do nothing, whatever a policy says; a person `on_hold` (security-roles.md R8, SEC-47) may read:
 * a call whose `write` is false goes on to the policies, any other call is refused. The METHOD decides what a write
 * is (hooks.ts passes it), never the action's name: the action `read` is also on writes. Without `call`, on_hold is
 * refused everywhere. Then the registered policies, in order; then the default. Per-record rules (the creator, the
 * step-2 finance lead, an eligible approver) come after, in the use case.
 */
export function requireRight(session: Session, status: PersonStatus, action: string, call?: CallFacts): void {
  const refuse = (why: string) => new ApiFailure("not_allowed", `the role ${session.access.role} may not ${action}${why}`);
  const onHoldRead = requireCallStatus(session, status, call, action);
  for (const policy of policies) {
    const decision = policy.decide({ session, status, action, loneMode: session.loneMode });
    if (decision === "allow") return;
    if (decision === "deny") throw refuse(` (role policy ${policy.name})`);
  }
  // A read of a person on hold is judged as the same read of an active person (version 1's can() refuses any other status).
  if (!defaultAllows(session, onHoldRead ? "active" : status, action)) throw refuse("");
}
