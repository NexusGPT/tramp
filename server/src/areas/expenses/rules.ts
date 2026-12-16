import { z } from "zod";
import { MAX_ACTIVE_FLAGS } from "./constants.js";
import { MoneyIn, idOf } from "./input.js";

/**
 * The written rules of an expense policy (expenses.md section 5 `policy_rule`, rows 21, 43, 45, 61), as tramp stores
 * them: `conditions` is an AND/OR tree of the facts a bank movement gives; `effect` depends on the kind. A condition
 * on free text or on a value read from the receipt is not offered (section 7: "A conditional-coding rule cannot use
 * free text or a value read from the receipt as its condition"). The seed's rules use the same grammar
 * (`category`, `declaration`, a `require` of one kind, `maxAmount`/`maxPerNight` limits). Rules other areas write into
 * the version (trip, pay_back, purchase_request: spine 18) are theirs: kept as written, never read here.
 */
export interface Condition {
  amountFrom?: z.infer<typeof MoneyIn>;
  amountBelow?: z.infer<typeof MoneyIn>;
  amountAbove?: z.infer<typeof MoneyIn>;
  counterpartyContains?: string[];
  cardLast4?: string[];
  /** A spend category (rule-eval.ts CATEGORY_WORDS). */
  category?: string;
  /** The rule is about a missing-receipt declaration, not the payment. */
  declaration?: boolean;
  all?: Condition[];
  any?: Condition[];
}
export const ConditionIn: z.ZodType<Condition> = z.lazy(() =>
  z
    .object({
      amountFrom: MoneyIn.optional(),
      amountBelow: MoneyIn.optional(),
      amountAbove: MoneyIn.optional(),
      counterpartyContains: z.array(z.string().min(1).max(100)).min(1).max(50).optional(),
      cardLast4: z.array(z.string().regex(/^\d{4}$/)).min(1).max(100).optional(),
      category: z.string().min(1).max(40).optional(),
      declaration: z.boolean().optional(),
      all: z.array(ConditionIn).min(1).max(20).optional(),
      any: z.array(ConditionIn).min(1).max(20).optional(),
    })
    .strict(),
);

export const KINDS = ["receipt", "memo", "attendees", "structured_file"] as const;
export type RequirementKind = (typeof KINDS)[number];

const Effect = {
  requirement: z.object({ require: z.union([z.enum(KINDS), z.array(z.enum(KINDS)).min(1, "a requirement rule names what it requires")]) }).strict(),
  flag: z.object({ passage: z.string().min(1).max(20).optional() }).strict(),
  limit: z.object({ passage: z.string().min(1).max(20).optional(), maxAmount: MoneyIn.optional(), maxPerNight: MoneyIn.optional() }).strict(),
  alert: z.object({ passage: z.string().min(1).max(20).optional() }).strict(),
  ai_clear: z.object({ clear: z.literal(true) }).strict(),
} as const;

const JsonObject = z.record(z.string(), z.unknown());

export const RuleIn = z
  .object({
    appliesTo: z.enum(["expense", "pay_back", "trip", "purchase_request"]),
    kind: z.enum(["requirement", "flag", "alert", "limit", "ai_clear"]),
    sentence: z.string().min(1).max(500),
    conditions: JsonObject,
    effect: JsonObject,
    outcome: z.enum(["out_of_policy", "needs_review"]).nullable().optional(),
    audience: JsonObject.nullable().optional(),
    notifyPersonId: idOf("per").nullable().optional(),
  })
  .strict()
  .superRefine((rule, ctx) => {
    if (rule.appliesTo !== "expense") return;
    const c = ConditionIn.safeParse(rule.conditions);
    if (!c.success) for (const i of c.error.issues) ctx.addIssue({ code: "custom", path: ["conditions", ...i.path.map(String)], message: i.message });
    const r = Effect[rule.kind].safeParse(rule.effect);
    if (!r.success) for (const i of r.error.issues) ctx.addIssue({ code: "custom", path: ["effect", ...i.path.map(String)], message: i.message });
    if (rule.kind === "flag" && !rule.outcome) ctx.addIssue({ code: "custom", path: ["outcome"], message: "a flag says what it makes the expense: out_of_policy or needs_review" });
    if (rule.kind === "alert" && !rule.notifyPersonId) ctx.addIssue({ code: "custom", path: ["notifyPersonId"], message: "an alert names the person to tell" });
  });
export type RuleIn = z.infer<typeof RuleIn>;

export const RulesIn = z
  .array(RuleIn)
  .max(500)
  .refine((rules) => rules.filter((r) => r.appliesTo === "expense" && r.kind === "flag").length <= MAX_ACTIVE_FLAGS, `at most ${MAX_ACTIVE_FLAGS} flag rules per entity`);

/** One stored rule of a version, as the engine reads it. */
export interface StoredRule {
  id: string;
  kind: RuleIn["kind"];
  appliesTo: RuleIn["appliesTo"];
  sentence: string;
  conditions: Condition;
  effect: Record<string, unknown>;
  outcome: "out_of_policy" | "needs_review" | null;
  notifyPersonId: string | null;
}

export { matches, requiredKinds, declarationLimitOf } from "./rule-eval.js";
export type { PaymentFacts } from "./rule-eval.js";
