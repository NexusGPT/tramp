/** The person states of security-roles.md R8. Version 1 holds `invited`, `active`, `removed`. */
export const PERSON_STATES = ["draft", "invited", "invite_expired", "active", "on_hold", "inactive", "removed"] as const;
export type PersonState = (typeof PERSON_STATES)[number];

/** R8, the moves an admin may make by hand (publish, expiry, first sign-in and SCIM happen elsewhere). */
const MOVES: Readonly<Record<PersonState, readonly PersonState[]>> = {
  draft: ["invited", "removed"],
  invited: ["removed"],
  invite_expired: ["invited", "removed"],
  active: ["on_hold", "inactive", "removed"],
  on_hold: ["active", "inactive", "removed"],
  inactive: ["active", "removed"],
  removed: [],
};

/** R8: null when the move is allowed, else the refusal text. A person never moves themself; the owner is never removed. */
export function moveProblem(input: { from: PersonState; to: PersonState; self: boolean; owner: boolean }): string | null {
  if (input.from === input.to) return null;
  if (input.self && ["on_hold", "inactive", "removed"].includes(input.to)) return "you cannot deactivate or remove yourself";
  if (input.owner && ["on_hold", "inactive", "removed"].includes(input.to)) return "hand ownership over first";
  return MOVES[input.from].includes(input.to) ? null : `a person who is ${input.from} cannot become ${input.to}`;
}

/**
 * R13: no one is their own manager and the links form no loop. `managerOf` is the current link of each person.
 * Answers the refusal text or null. Example: setting Camille's manager to Sophie while Sophie reports to Camille.
 */
export function loopProblem(personId: string, managerId: string | null, managerOf: ReadonlyMap<string, string | null>): string | null {
  if (managerId === null) return null;
  if (managerId === personId) return "a person cannot be their own manager";
  const seen = new Set<string>([personId]);
  let at: string | null = managerId;
  while (at !== null) {
    if (seen.has(at)) return "this manager link makes a loop";
    seen.add(at);
    at = managerOf.get(at) ?? null;
  }
  return null;
}

/** SEC-33: the label People shows for a person of an outside firm. */
export function externalLabel(firm: string | null): string | null {
  return firm === null || firm.trim() === "" ? null : `external · ${firm.trim()}`;
}
