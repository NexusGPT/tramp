import { z } from "zod";
import { randomBody } from "../../../core/ids.js";
import { brusselsDateTime } from "../../../ports/clock.js";
import { ApiFailure } from "../../../ports/http.js";
import { DEV_PAGE_SIZE } from "./constants.js";

/** A new id of a version 2 record of this area: its prefix (section 5) then 20 random lowercase letters or digits. */
export function newV2Id(prefix: "dap" | "dtk" | "whk" | "whe" | "whd" | "iss" | "vdm" | "ctb" | "ccl" | "crw" | "lsg" | "sgs"): string {
  return `${prefix}_${randomBody(20)}`;
}

/** An instant `seconds` after `iso`, written with the Brussels offset like every instant of the contract. */
export function addSeconds(iso: string, seconds: number): string {
  return brusselsDateTime(new Date(new Date(iso).getTime() + seconds * 1000));
}

/** True when `iso` lies strictly before `now`. */
export function isPast(iso: string | null, now: string): boolean {
  return iso !== null && new Date(iso).getTime() <= new Date(now).getTime();
}

/** Keyset paging of every public list (DEV-15): `after` (the last id of the previous page) and `pageSize` 2 to 100. */
const PageQuery = z
  .object({
    after: z.string().regex(/^[a-z]{2,5}_[0-9a-z]{6,40}$/).optional(),
    pageSize: z.coerce.number().int().min(DEV_PAGE_SIZE.min).max(DEV_PAGE_SIZE.max).optional(),
  })
  .passthrough();

export function pageOf(query: unknown): { after: string | null; pageSize: number } {
  const parsed = PageQuery.safeParse(query ?? {});
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => ({ path: `/${i.path.join("/")}`, problem: i.message }));
    throw new ApiFailure("invalid", `the paging does not hold: ${fields.map((f) => f.path).join(", ")}`, { fields });
  }
  return { after: parsed.data.after ?? null, pageSize: parsed.data.pageSize ?? DEV_PAGE_SIZE.default };
}

/** Parses a body or query with a schema of this area, answering 400 invalid with every wrong field. */
export function parseOr400<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value ?? {});
  if (parsed.success) return parsed.data;
  const fields = parsed.error.issues.map((i) => ({ path: `/${i.path.join("/")}`, problem: i.message }));
  throw new ApiFailure("invalid", "the request does not hold", { fields });
}

/**
 * A list of strings read from a column 0003 types as `text` where the area file means `text[]` (auth_code.scopes,
 * reported to the lead): a JS array, or a Postgres array literal `{a,b}` as text.
 */
export function asTextArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== "string" || value === "") return [];
  const inner = value.startsWith("{") && value.endsWith("}") ? value.slice(1, -1) : value;
  return inner === "" ? [] : inner.split(",").map((s) => s.replace(/^"|"$/g, ""));
}
