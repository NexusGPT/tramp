import { CATEGORY_WORDS, DECLARATION_MAX_CENTS, DEFAULT_REQUIREMENTS } from "./constants.js";
import { fold } from "./db.js";
import type { Condition, RequirementKind, StoredRule } from "./rules.js";
import { KINDS } from "./rules.js";

/**
 * The facts of a payment a condition may read. `amountCents` is the payment's EURO value (the policy's lines are in
 * euros), converted at the ECB rate when the account is in another currency; null when no rate is known.
 * `declaration` is true only when a declaration is being judged.
 */
export interface PaymentFacts {
  amountCents: number | null;
  counterparty: string;
  last4: string | null;
  declaration?: boolean;
}

/** A spend category of a payment, from the words of its counterparty (CATEGORY_WORDS); an unknown category never matches. */
function inCategory(category: string, counterparty: string): boolean {
  const words = CATEGORY_WORDS[category.toLowerCase()];
  return words !== undefined && words.some((w) => fold(counterparty).includes(w));
}

/**
 * True when every key of the condition holds for the payment (an empty condition holds for every payment). With no
 * euro value, an amount line cannot be judged, so the careful side holds: "from" and "above" apply (ask the receipt,
 * raise the flag), "below" does not (never clear a payment whose size is unknown).
 */
export function matches(c: Condition, f: PaymentFacts): boolean {
  const cents = f.amountCents;
  if (c.amountFrom && cents !== null && cents < c.amountFrom.cents) return false;
  if (c.amountBelow && (cents === null || cents >= c.amountBelow.cents)) return false;
  if (c.amountAbove && cents !== null && cents <= c.amountAbove.cents) return false;
  if (c.counterpartyContains && !c.counterpartyContains.some((w) => fold(f.counterparty).includes(fold(w)))) return false;
  if (c.cardLast4 && (f.last4 === null || !c.cardLast4.includes(f.last4))) return false;
  if (c.category !== undefined && !inCategory(c.category, f.counterparty)) return false;
  if ((c.declaration === true) !== (f.declaration === true)) return false;
  if (c.all && !c.all.every((x) => matches(x, f))) return false;
  if (c.any && !c.any.some((x) => matches(x, f))) return false;
  return true;
}

const isKind = (k: unknown): k is RequirementKind => typeof k === "string" && (KINDS as readonly string[]).includes(k);

/**
 * What a payment must carry: the union of the matching expense requirement rules. A version that has NO expense
 * requirement rule (no policy at all, or one another area wrote: a trip or pay-back policy) keeps the default rule set,
 * which "cannot be deleted" (section 7).
 */
export function requiredKinds(rules: readonly StoredRule[] | null, f: PaymentFacts): RequirementKind[] {
  const own = (rules ?? []).filter((r) => r.kind === "requirement" && r.appliesTo === "expense");
  if (own.length === 0) return [...DEFAULT_REQUIREMENTS];
  const wanted = new Set<RequirementKind>();
  for (const r of own) {
    if (!matches(r.conditions, f)) continue;
    const req = r.effect.require;
    for (const k of Array.isArray(req) ? req : [req]) if (isKind(k)) wanted.add(k);
  }
  return KINDS.filter((k) => wanted.has(k));
}

/** The most a declaration may cover: the published "Declarations up to …" limit of the entity, else EXP_DECLARATION_MAX. */
export function declarationLimitOf(rules: readonly StoredRule[] | null): number {
  for (const r of rules ?? []) {
    if (r.appliesTo !== "expense" || r.kind !== "limit" || r.conditions.declaration !== true) continue;
    const max = r.effect.maxAmount as { cents?: unknown; currency?: unknown } | undefined;
    if (typeof max?.cents === "number" && max.currency === "EUR") return max.cents;
  }
  return DECLARATION_MAX_CENTS;
}
