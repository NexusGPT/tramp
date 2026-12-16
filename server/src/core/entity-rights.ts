import type { PersonStatus } from "@tramp/contracts";
import type { Session } from "../ports/context.js";
import { requireRight, rolePolicies } from "./access.js";
import { collectInputIds, notFound } from "./scope.js";

/**
 * The companies where a person holds one action (the cash read's probe P3): a role add-on limited to some companies
 * grants its actions there only. The first role policy that decides the action answers; when it allows, its
 * `entitiesFor` may narrow it (security-roles: base role and groups grant every company of the invite, each add-on
 * its own entityIds); with no narrowing, every company of the invite. Always within session.entityIds, in its order;
 * [] when the person does not hold the action at all. Areas filter their reads on it (svc-cash first).
 */
export function entitiesWithRight(session: Session, status: PersonStatus, action: string): string[] {
  for (const policy of rolePolicies()) {
    const decision = policy.decide({ session, status, action, loneMode: session.loneMode });
    if (decision === "abstain") continue;
    if (decision === "deny") return [];
    const narrowed = policy.entitiesFor?.({ session, status, action }) ?? null;
    return narrowed === null ? [...session.entityIds] : session.entityIds.filter((e) => narrowed.includes(e));
  }
  try {
    requireRight(session, status, action, { write: false });
    return [...session.entityIds];
  } catch {
    return [];
  }
}

/**
 * The core's per-route check after the right (hooks.ts): every entityId or entityIds the call names (path, query,
 * body, any depth) must be a company where the person holds the route's action; else not_found, the body of a
 * company outside the invite (a refusal never says the company exists).
 */
export function requireEntitiesWithRight(session: Session, status: PersonStatus, action: string, inputs: unknown[]): void {
  const named = inputs.flatMap((i) => collectInputIds(i)).filter((x) => x.key === "entityId" || x.key === "entityIds");
  if (named.length === 0) return;
  const allowed = entitiesWithRight(session, status, action);
  if (allowed.length === session.entityIds.length) return; // nothing narrowed: the scope check already holds
  for (const { id } of named) if (!allowed.includes(id)) throw notFound();
}
