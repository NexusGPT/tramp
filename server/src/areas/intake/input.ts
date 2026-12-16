import type { z } from "zod";
import { ApiFailure } from "../../ports/index.js";

/**
 * Parses one input of a version 2 request with this area's schema. The registrar attaches no schema to a version 2
 * route (docs/CONTRACT-V2.md "Known gaps": app.ts validates version 1 routes only), so a bad input must become
 * 400 `invalid` with its fields here, never a 500.
 */
export function parseInput<S extends z.ZodType>(schema: S, value: unknown, where: "body" | "query" | "params"): z.infer<S> {
  const result = schema.safeParse(value ?? {});
  if (result.success) return result.data;
  const fields = result.error.issues.map((i) => ({ path: `/${where}${i.path.length > 0 ? `/${i.path.join("/")}` : ""}`, problem: i.message }));
  throw new ApiFailure("invalid", "some details are not right", { fields });
}
