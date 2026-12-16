import { z } from "zod";
import { EntityId, OrganisationId, PersonId } from "./primitives.js";

/**
 * The organisation model (docs/PRD.md "## Organisation model", docs/CONTRACT.md
 * "## Organisation model"): one organisation > one or more entities > people.
 * Every query of the service reaches entity data ONLY through `entitiesInScope`.
 */

export const Role = z
  .enum(["member", "finance_lead", "accountant"])
  .describe("member: works the entities of the invite · finance_lead: all entities, second approval · accountant: all entities, read and download only.");
export type Role = z.infer<typeof Role>;

export const PersonStatus = z
  .enum(["invited", "active", "removed"])
  .describe("invited: code sent, never signed in · active: signed in at least once · removed: no access.");
export type PersonStatus = z.infer<typeof PersonStatus>;

/** Scope of a member: the whole organisation, or named entities (at least one). */
export const Scope = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("organisation") }).strict(),
  z.object({ kind: z.literal("entities"), entityIds: z.array(EntityId).min(1) }).strict(),
]);
export type Scope = z.infer<typeof Scope>;

const WholeOrganisation = z.object({ kind: z.literal("organisation") }).strict();

/**
 * Role and scope, as ONE value. A finance lead or an accountant with a scope of named entities cannot be
 * constructed: their scope is the whole organisation by type (illegal state unrepresentable).
 */
export const Access = z.discriminatedUnion("role", [
  z.object({ role: z.literal("member"), scope: Scope }).strict(),
  z.object({ role: z.literal("finance_lead"), scope: WholeOrganisation }).strict(),
  z.object({ role: z.literal("accountant"), scope: WholeOrganisation }).strict(),
]);
export type Access = z.infer<typeof Access>;

/** The minimum of a person the model needs. */
export interface ScopedPerson {
  id: string;
  organisationId: string;
  status: PersonStatus;
  access: Access;
}
export interface ScopedEntity {
  id: string;
  organisationId: string;
}

/**
 * THE one function every query uses. Returns the ids of the entities this person may see, in the order given.
 * - Only entities of the person's own organisation.
 * - A removed person sees nothing; an invited person who has not signed in has no session, so this is not reached.
 * - member + scope 'entities': only the named entities (names of other organisations are ignored).
 * - member + scope 'organisation', finance_lead, accountant: every entity of the organisation.
 * A record of an entity outside this list answers `not_found`, exactly like a record that does not exist.
 */
export function entitiesInScope(person: ScopedPerson, entities: readonly ScopedEntity[]): string[] {
  if (person.status === "removed") return [];
  const own = entities.filter((e) => e.organisationId === person.organisationId);
  const scope = person.access.scope;
  if (scope.kind === "organisation") return own.map((e) => e.id);
  const named = new Set(scope.entityIds);
  return own.filter((e) => named.has(e.id)).map((e) => e.id);
}

/** Roles that can approve a bill or a reason. The accountant reads only and never counts. */
export const APPROVER_ROLES: Record<Role, boolean> = {
  member: true,
  finance_lead: true,
  accountant: false,
};

/**
 * Lone-person mode: exactly ONE active person who can approve.
 * Computed at each call from the people list, never stored, so it cannot go stale.
 * In lone mode that person holds every role; the second approval and the creator rule are off, and the
 * screens say "You approve alone".
 */
export function isLonePersonMode(people: readonly Pick<ScopedPerson, "status" | "access">[]): boolean {
  let approvers = 0;
  for (const p of people) {
    if (p.status === "active" && APPROVER_ROLES[p.access.role]) approvers += 1;
  }
  return approvers === 1;
}

/** The Group screen and its menu entry exist only with two or more entities. */
export const GROUP_MIN_ENTITIES = 2;
export function isGroupShown(entityCount: number): boolean {
  return entityCount >= GROUP_MIN_ENTITIES;
}

/** Everything a person can be refused. One action per write route group. */
export const Action = z.enum([
  "read",
  "export_month",
  "add_document",
  "set_reason",
  "decide_reason",
  "confirm_pair",
  "send_request",
  "decide_duplicate",
  "add_bill",
  "correct_bill",
  "approve_bill",
  "pay_bill",
  "change_rules",
  "invite_person",
  "remove_person",
  "add_entity",
  "update_organisation",
  "manage_connection",
  "register_device",
]);
export type Action = z.infer<typeof Action>;

/**
 * Rights per role. TOTAL: a new action or role is a build error until every cell is decided.
 * "member" rights apply only inside the member's entities (entitiesInScope); the other two see all.
 * Approving a given bill has further rules (creator, step 2 = finance lead): domain-approval owns them.
 */
export const RIGHTS: Record<Role, Record<Action, boolean>> = {
  member: {
    read: true,
    export_month: false,
    add_document: true,
    set_reason: true,
    decide_reason: false,
    confirm_pair: true,
    send_request: true,
    decide_duplicate: true,
    add_bill: true,
    correct_bill: true,
    approve_bill: true,
    pay_bill: true,
    change_rules: false,
    invite_person: false,
    remove_person: false,
    add_entity: false,
    update_organisation: false,
    manage_connection: false,
    register_device: true,
  },
  finance_lead: {
    read: true,
    export_month: true,
    add_document: true,
    set_reason: true,
    decide_reason: true,
    confirm_pair: true,
    send_request: true,
    decide_duplicate: true,
    add_bill: true,
    correct_bill: true,
    approve_bill: true,
    pay_bill: true,
    change_rules: true,
    invite_person: true,
    remove_person: true,
    add_entity: true,
    update_organisation: true,
    manage_connection: true,
    register_device: true,
  },
  accountant: {
    read: true,
    export_month: true,
    add_document: false,
    set_reason: false,
    decide_reason: false,
    confirm_pair: false,
    send_request: false,
    decide_duplicate: false,
    add_bill: false,
    correct_bill: false,
    approve_bill: false,
    pay_bill: false,
    change_rules: false,
    invite_person: false,
    remove_person: false,
    add_entity: false,
    update_organisation: false,
    manage_connection: false,
    register_device: true,
  },
};

/**
 * May this person do this action at all (before the per-record rules)?
 * The lone person holds every role, so every action is open to them.
 */
export function can(person: Pick<ScopedPerson, "status" | "access">, action: Action, loneMode: boolean): boolean {
  if (person.status !== "active") return false;
  if (loneMode && APPROVER_ROLES[person.access.role]) return true;
  return RIGHTS[person.access.role][action];
}

/** The session's view of the person, returned by GET /v1/me. */
export const Me = z
  .object({
    person: z
      .object({ id: PersonId, name: z.string(), initials: z.string().max(3), email: z.email() })
      .strict(),
    access: Access,
    organisation: z
      .object({
        id: OrganisationId,
        name: z.string(),
        entityWord: z
          .object({ singular: z.string().min(1), plural: z.string().min(1) })
          .strict()
          .describe("The organisation's own word for an entity, e.g. Centre / Centres. Screens use it everywhere."),
      })
      .strict(),
    entitiesInScope: z.array(z.object({ id: EntityId, name: z.string() }).strict()),
    loneMode: z.boolean().describe("Exactly one active approver in the organisation: 'You approve alone'."),
    groupShown: z.boolean().describe("The organisation has two or more entities: isGroupShown(entityCount)."),
    entityCount: z
      .number()
      .int()
      .min(1)
      .describe("Entities of the WHOLE organisation, whatever this person's scope: a member's groupShown is checkable from her own answer."),
    rights: z.record(Action, z.boolean()).describe("can(person, action, loneMode) for every action."),
    dataMode: z
      .enum(["full", "photos_and_files_only"])
      .describe("photos_and_files_only: this copy of tramp runs without a Nexus account (no bank feed, no mailbox search)."),
  })
  .strict();
export type Me = z.infer<typeof Me>;
