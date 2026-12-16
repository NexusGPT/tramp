import { z } from "zod";
import { ApiFailure } from "../../ports/index.js";

/** Validates one input part against its schema: a failure is 400 invalid naming each field (never a cast). */
export function parseInput<S extends z.ZodType>(schema: S, value: unknown, where: "body" | "query" | "params"): z.infer<S> {
  const result = schema.safeParse(value ?? {});
  if (result.success) return result.data;
  const fields = result.error.issues.map((i) => ({ path: `/${where}${i.path.length > 0 ? `/${i.path.join("/")}` : ""}`, problem: i.message }));
  throw new ApiFailure("invalid", "some details are not right", { fields });
}

export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date YYYY-MM-DD");
export const Cents = z.number().int().min(0);
export const MoneyIn = z.object({ cents: Cents, currency: z.string().regex(/^[A-Z]{3}$/) }).strict();
export const idOf = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[0-9a-z]{6,40}$`), `a ${prefix}_ id`);
/** Text a person typed, trimmed; blank is refused. */
export const Words = (max: number) => z.string().trim().min(1, "required").max(max);
