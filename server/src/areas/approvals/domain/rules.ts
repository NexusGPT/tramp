import type { Condition } from "./tree.js";

/**
 * The pure rules of the engine: conditions (APR-17), when a step is met (APR-04), and who may act on a task (APR-33,
 * rules 1 and 15). No I/O.
 */

/** A field's value as a condition compares it: a Money compares by its cents; text and numbers as they are. */
function comparable(v: unknown): unknown {
  if (v !== null && typeof v === "object" && "cents" in v) return (v as { cents: unknown }).cents;
  return v;
}
const isSet = (v: unknown) => v !== null && v !== undefined && v !== "";
const unconverted = (v: unknown) => v !== null && typeof v === "object" && "cents" in v && "currency" in v && (v as { currency: unknown }).currency !== "EUR";

/**
 * Does the condition hold for these subject fields? Operators of APR-17: is, is not, greater, less, between (both
 * bounds included; a null bound is open), is set, is not set. "Amount at least €500" = between [50000, null].
 */
export function conditionHolds(c: Condition, fields: Record<string, unknown>): boolean {
  // An amount no rate put in euros (a foreign bill with no rate) is never compared as euros: a comparison on it holds,
  // so its step applies (more approval, never fewer on a guess; docs/CORE-SEAMS-V2.md, a foreign bill with no rate).
  if (unconverted(fields[c.field]) && c.operator !== "is_set" && c.operator !== "is_not_set") return true;
  const v = comparable(fields[c.field]);
  const want = c.value;
  switch (c.operator) {
    case "is_set":
      return isSet(v);
    case "is_not_set":
      return !isSet(v);
    case "is":
      return Array.isArray(want) ? want.map(comparable).includes(v) : v === comparable(want);
    case "is_not":
      return Array.isArray(want) ? !want.map(comparable).includes(v) : v !== comparable(want);
    case "greater":
      return typeof v === "number" && typeof comparable(want) === "number" && v > (comparable(want) as number);
    case "less":
      return typeof v === "number" && typeof comparable(want) === "number" && v < (comparable(want) as number);
    case "between": {
      if (typeof v !== "number" || !Array.isArray(want)) return false;
      const [lo, hi] = want.map(comparable);
      return (typeof lo !== "number" || v >= lo) && (typeof hi !== "number" || v <= hi);
    }
  }
}

/** A step's kind: any one, all of its people, or several (min_count). */
export type StepKind = "require_any" | "require_all" | "several";

/** Is the step met by these approvals (the distinct people who approved it)? APR-04. */
export function stepMet(kind: string, minCount: number | null, eligible: readonly string[], approvedBy: readonly string[]): boolean {
  const given = new Set(approvedBy);
  if (kind === "require_all") return eligible.length > 0 && eligible.every((id) => given.has(id));
  if (kind === "several") return given.size >= (minCount ?? 2);
  return given.size >= 1;
}

/**
 * The people of one task, fixed at opening (rule 1): the named people minus the creator, the requester and anyone
 * who acts for the requester. Left empty: the fallback group (rule 15: the entity's finance leads minus the creator
 * and the requester). Still empty: nobody (the flow waits, "needs another approver").
 */
export function eligibleFor(input: {
  named: readonly string[];
  creatorId: string;
  requesterId: string;
  actsForRequester: readonly string[];
  fallback: readonly string[];
}): { eligible: string[]; usedFallback: boolean } {
  const out = new Set([input.creatorId, input.requesterId, ...input.actsForRequester]);
  const named = [...new Set(input.named)].filter((id) => !out.has(id));
  if (named.length > 0) return { eligible: named, usedFallback: false };
  return { eligible: [...new Set(input.fallback)].filter((id) => !out.has(id)), usedFallback: true };
}
