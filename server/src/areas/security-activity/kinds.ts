import { ROUTES, V2 } from "@tramp/contracts";
import { phraseOf } from "./words.js";

/**
 * SEC-26 (security-roles.md section 7 "Event kinds of this area"): every action of the contract names ONE event kind,
 * plus the security kinds. The event log stores the action (the operationId, or a kind a sign-in or job writes
 * itself); the kind is read from this table, so no route can land without a kind (tests/areas/security-activity).
 */
export interface EventKind {
  kind: string;
  words: string;
  /** The area file the kind comes from ("version 1" for a version 1 route). */
  area: string;
}

/** The security kinds of section 7, in the area file's order, with their words. */
const SECURITY_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["auth.signed_in", "signed in"], ["auth.sign_in_refused", "was refused at sign-in"], ["auth.locked", "was locked out"],
  ["auth.signed_out", "signed out"], ["auth.signed_out_everywhere", "signed out everywhere"], ["auth.second_step_reset", "reset the second step"],
  ["auth.device_trusted", "trusted a device"], ["auth.phone_approval", "answered a phone sign-in approval"],
  ["security.methods_changed", "changed the sign-in methods"], ["security.strict_two_step_changed", "changed strict two-step"],
  ["security.provider_added", "added an identity provider"], ["security.provider_removed", "removed an identity provider"],
  ["security.domain_verified", "verified an email domain"], ["connection.connected", "connected"], ["connection.disconnected", "disconnected"],
  ["role.created", "created role"], ["role.changed", "changed role"], ["role.deleted", "deleted role"], ["person.invited", "invited"],
  ["person.invite_accepted", "accepted the invite"], ["person.role_changed", "changed the role of"], ["person.scope_changed", "changed the scope of"],
  ["person.manager_changed", "changed the manager of"], ["person.state_changed", "changed the state of"], ["person.removed", "removed"],
  ["person.previewed", "previewed tramp as"], ["structure.department_changed", "changed department"], ["structure.location_moved", "moved location"],
  ["provisioning.synced", "synced people from the identity provider"], ["organisation.owner_changed", "changed the owner of"],
  ["organisation.closure_asked", "asked to close"], ["organisation.closed", "closed"], ["secret.replaced", "replaced a stored secret"],
];
export const SECURITY_KINDS: readonly EventKind[] = SECURITY_PAIRS.map(([kind, words]) => ({ kind, words, area: "security-roles" }));

/**
 * The actions that write a named kind instead of the generic `<subject>.<action>` one. Each security kind is claimed
 * by at most one action; the kinds with no route here are written by their own part (a sign-in step, a job).
 */
export const ACTION_KIND: Readonly<Record<string, string>> = {
  openSession: "auth.signed_in", signOut: "auth.signed_out", invitePerson: "person.invited", removePerson: "person.removed",
  startConnection: "connection.connected", disconnectConnection: "connection.disconnected", signOutEverywhere: "auth.signed_out_everywhere",
  resetSecondStep: "auth.second_step_reset", answerPhoneApproval: "auth.phone_approval", updateSecurity: "security.methods_changed",
  addProvider: "security.provider_added", removeProvider: "security.provider_removed", checkSecurityDomain: "security.domain_verified",
  createRole: "role.created", updateRole: "role.changed", deleteRole: "role.deleted", join: "person.invite_accepted",
  setScope: "person.scope_changed", previewPerson: "person.previewed", transferOwnership: "organisation.owner_changed",
  createClosure: "organisation.closure_asked", updateDepartment: "structure.department_changed", updateLocation: "structure.location_moved",
  bankAccountsSupplier: "supplier.bank_account_changed",
};

/** The subject of a route: its first path word after the version, singular, snake case ("/v1/po-matches/{id}" → "po_match"). */
export function subjectOf(path: string): string {
  const head = path.split("/").filter((s) => s.length > 0 && !s.startsWith("{") && !["v1", "v2", "scim"].includes(s))[0] ?? "tramp";
  const snake = head.toLowerCase().replace(/-/g, "_");
  if (snake.endsWith("ies")) return `${snake.slice(0, -3)}y`;
  if (/(ches|shes|sses|xes)$/.test(snake)) return snake.slice(0, -2);
  if (snake.endsWith("s") && !snake.endsWith("ss") && !snake.endsWith("us")) return snake.slice(0, -1);
  return snake;
}

/** "approveBill" → "approve_bill". */
export function snakeOf(operationId: string): string {
  return operationId.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

interface WriteRoute {
  operationId: string;
  path: string;
  area: string;
}

/** Every write of the contract: version 1's route table and version 2's (every method but GET). */
export function writeRoutes(): WriteRoute[] {
  const v1 = ROUTES.filter((r) => r.method !== "GET").map((r) => ({ operationId: r.operationId, path: r.path, area: "version 1" }));
  const v2 = V2.V2_ROUTES.filter((r) => r.method !== "GET").map((r) => ({ operationId: r.operationId, path: r.path, area: r.area }));
  return [...v1, ...v2];
}

const securityWords = new Map(SECURITY_KINDS.map((k) => [k.kind, k.words]));

function kindTable(): Map<string, EventKind> {
  const byAction = new Map<string, EventKind>();
  for (const r of writeRoutes()) {
    const named = ACTION_KIND[r.operationId];
    const kind = named ?? `${subjectOf(r.path)}.${snakeOf(r.operationId)}`;
    byAction.set(r.operationId, { kind, words: securityWords.get(kind) ?? phraseOf(r.operationId), area: r.area });
  }
  return byAction;
}

/** action (operationId) → its kind. Built once from the two route tables. */
export const KIND_OF_ACTION: ReadonlyMap<string, EventKind> = kindTable();

/** A kind with the route actions that write it (none for a kind a sign-in step or a job writes directly). */
export interface KindEntry extends EventKind {
  actions: string[];
}

/** Every kind tramp names: one per write action, plus the security kinds no route writes. */
export function allKinds(): KindEntry[] {
  const seen = new Map<string, KindEntry>();
  for (const [action, k] of KIND_OF_ACTION) seen.set(k.kind, { ...k, actions: [...(seen.get(k.kind)?.actions ?? []), action] });
  for (const k of SECURITY_KINDS) if (!seen.has(k.kind)) seen.set(k.kind, { ...k, actions: [] });
  return [...seen.values()].sort((a, b) => a.kind.localeCompare(b.kind));
}

/** The kind of a stored action. An action written as a kind itself (a sign-in step, `job.<name>`) is its own kind. */
export function kindOf(action: string): EventKind {
  const known = KIND_OF_ACTION.get(action);
  if (known !== undefined) return known;
  return { kind: action, words: securityWords.get(action) ?? phraseOf(action.replace(/^[a-z_]+\./, "")), area: "unknown" };
}

/** The stored actions of a kind: its route action(s), plus the kind itself when a part writes the kind directly. */
export function actionsOfKind(kind: string): string[] {
  const actions = [...KIND_OF_ACTION.entries()].filter(([, k]) => k.kind === kind).map(([a]) => a);
  return [...actions, kind];
}

export function isKnownKind(kind: string): boolean {
  return allKinds().some((k) => k.kind === kind) || /^job\.[a-z0-9_.-]+$/.test(kind);
}
