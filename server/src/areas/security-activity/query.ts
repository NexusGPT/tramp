import { z } from "zod";
import { ApiFailure } from "../../ports/http.js";
import { isKnownKind } from "./kinds.js";

/**
 * The inputs of GET /v1/activity (security-roles.md section 6: actor, affectedPerson, kind, entityId, from, to, q,
 * ownItem, cursor, pageSize 1 to 100, default 50). The contract leaves version 2 query shapes open, so they are
 * checked here, at the boundary; a refusal is the contract's `invalid` with the field that failed.
 */
export const ACTIVITY_PAGE_SIZE = 50; // security-roles.md section 7, ACTIVITY_PAGE_SIZE
export const ACTIVITY_PAGE_MAX = 100;

const PERSON_ID = /^per_[0-9a-z]{6,40}$/;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date YYYY-MM-DD");

export const ActivityQuery = z
  .object({
    actor: z.union([z.literal("tramp"), z.string().regex(PERSON_ID, "a person id or 'tramp'")]).optional(),
    affectedPerson: z.string().regex(PERSON_ID, "a person id").optional(),
    kind: z.string().refine(isKnownKind, "a kind of GET /v1/activity/kinds").optional(),
    entityId: z.string().regex(/^ent_[0-9a-z]{6,40}$/, "an entity id").optional(),
    from: day.optional(),
    to: day.optional(),
    q: z.string().trim().min(1).max(200).optional(),
    ownItem: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
    cursor: z.string().max(400).optional(),
    pageSize: z.coerce.number().int().min(1).max(ACTIVITY_PAGE_MAX).default(ACTIVITY_PAGE_SIZE),
  })
  .strict();
export type ActivityQuery = z.infer<typeof ActivityQuery>;

/** Where a page stops: the (at, id) of its last row; the next page starts strictly after it (newest first). */
export interface Cursor {
  /** The row's instant in whole microseconds since 1970 (exact, unlike a formatted time). */
  atMicros: string;
  id: string;
}
const CursorShape = z.object({ atMicros: z.string().regex(/^\d{1,20}$/), id: z.string().regex(/^evt_[0-9a-z]{6,40}$/) }).strict();

export function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
}

export function decodeCursor(text: string): Cursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
  } catch {
    parsed = null;
  }
  const c = CursorShape.safeParse(parsed);
  if (!c.success) throw new ApiFailure("invalid", "the cursor is not one this service gave", { fields: [{ path: "/cursor", problem: "unknown cursor" }] });
  return c.data;
}

export function parseActivityQuery(raw: unknown): ActivityQuery {
  const r = ActivityQuery.safeParse(raw ?? {});
  if (r.success) return r.data;
  const fields = r.error.issues.map((i) => ({ path: `/${i.path.join("/")}`, problem: i.message }));
  throw new ApiFailure("invalid", "the Activity filters do not match the contract", { fields });
}
