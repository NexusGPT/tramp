import { ADD_ON_BASES, NOT_FOR_ADMIN, builtIn } from "./built-in-roles.js";

/** One role as stored (table `role`), in the shape the rules read. */
export interface RoleFacts {
  id: string;
  name: string;
  kind: "base" | "add_on";
  builtIn: string | null;
  actions: string[];
  fixedActions: string[];
  basesAllowed: string[] | null;
}

/** What a person holds: the base role, the add-ons (each with its entity limit, null = whole), the groups' roles. */
export interface Assignment {
  personId: string;
  owner: boolean;
  base: RoleFacts;
  addOns: Array<{ role: RoleFacts; entityIds: string[] | null }>;
  groupRoles: RoleFacts[];
}

/**
 * R3: the union of the actions of the base role, the add-on roles and the roles of the person's groups. An add-on
 * limited to named entities still grants its actions; its entity limit is applied by the scope of each record (R7).
 * The owner holds every action.
 */
export function actionsOf(a: Assignment): Set<string> {
  const out = new Set<string>(a.base.actions);
  for (const { role } of a.addOns) for (const x of role.actions) out.add(x);
  for (const role of a.groupRoles) for (const x of role.actions) out.add(x);
  return out;
}

/** The decision of the role policy for one action (server/src/core/access.ts RolePolicy). */
export function decideAction(a: Assignment, action: string): "allow" | "deny" {
  if (a.owner || a.base.builtIn === "owner") return "allow";
  if (a.base.builtIn === "admin" && NOT_FOR_ADMIN.includes(action)) return "deny";
  if (a.base.builtIn === "admin") return "allow";
  return actionsOf(a).has(action) ? "allow" : "deny";
}

/**
 * R7 for one action: null when the person holds it everywhere (owner, admin, the base role or a group grants it, or
 * an add-on with no entity limit); else the union of the entities of the add-ons that grant it ([] when none).
 */
export function entitiesOfAction(a: Assignment, action: string): string[] | null {
  if (a.owner || a.base.builtIn === "owner" || a.base.builtIn === "admin") return null;
  if (a.base.actions.includes(action) || a.groupRoles.some((r) => r.actions.includes(action))) return null;
  const granting = a.addOns.filter(({ role }) => role.actions.includes(action));
  if (granting.some(({ entityIds }) => entityIds === null)) return null;
  return [...new Set(granting.flatMap(({ entityIds }) => entityIds ?? []))];
}

/** The key an add-on is checked under for R5: a built-in key, or `custom` for a role an admin made. */
export function comboKey(role: RoleFacts): string {
  return role.builtIn ?? "custom";
}

/**
 * R5: an add-on goes only on the bases it allows. Answers the refusal text naming the allowed bases, or null.
 * Example: "finance lead goes only on employee, accountant, it_admin, member".
 */
export function combinationProblem(base: RoleFacts, addOn: RoleFacts): string | null {
  if (addOn.kind !== "add_on" && !(addOn.builtIn !== null && ADD_ON_BASES[addOn.builtIn])) return `${addOn.name} is a base role, not an add-on`;
  const allowed = (addOn.builtIn !== null ? (ADD_ON_BASES[addOn.builtIn] ?? builtIn(addOn.builtIn)?.basesAllowed) : null) ?? addOn.basesAllowed ?? ADD_ON_BASES.custom ?? [];
  const baseKey = base.builtIn ?? "custom";
  return allowed.includes(baseKey as never) ? null : `${addOn.name} goes only on ${allowed.join(", ")}`;
}

/** R19: a person gives a role only when they hold every action in it; only an owner or admin gives `admin`. */
export function grantProblem(granter: Assignment | null, role: RoleFacts): string | null {
  if (role.builtIn === "owner") return "ownership moves only by handing it over (R9)";
  // A person with version 1's role only (a finance lead reaches here) gives every role but admin.
  if (granter === null) return role.builtIn === "admin" ? "only an owner or an admin gives admin" : null;
  if (granter.owner || granter.base.builtIn === "owner" || granter.base.builtIn === "admin") return null;
  if (role.builtIn === "admin" || role.builtIn === "owner") return "only an owner or an admin gives admin";
  const held = actionsOf(granter);
  const missing = role.actions.filter((x) => !held.has(x));
  return missing.length === 0 ? null : `you do not hold ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? "…" : ""}`;
}

/** R6: an update that switches a fixed action off, or edits owner or admin, answers this refusal. */
export function fixedActionProblem(role: RoleFacts, nextActions: string[]): string | null {
  if (role.builtIn === "owner" || role.builtIn === "admin") return `${role.name} cannot be edited`;
  const dropped = role.fixedActions.filter((x) => !nextActions.includes(x));
  return dropped.length === 0 ? null : `fixed action ${dropped.join(", ")} cannot be switched off`;
}
