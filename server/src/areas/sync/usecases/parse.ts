import type { z } from "zod";
import { ApiFailure } from "../../../ports/http.js";

/** Parses a request part with its schema; a mismatch answers 400 invalid naming each field and problem. */
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const fields = r.error.issues.map((i) => ({ path: i.path.join(".") || "(body)", problem: i.message }));
  throw new ApiFailure("invalid", `the request does not fit: ${fields.map((f) => `${f.path}: ${f.problem}`).join("; ")}`, { fields });
}
