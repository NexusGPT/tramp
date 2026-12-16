import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { ApiFailure } from "../../ports/index.js";

/**
 * The boundary of every expenses route: a version 2 key registers without a schema (server/src/app.ts), so each
 * handler parses its own path, query and body here. A bad input answers `invalid` naming each field, never a 500.
 */
export function parse<T extends z.ZodType>(schema: T, value: unknown, where: "body" | "query" | "params"): z.infer<T> {
  const r = schema.safeParse(value ?? {});
  if (r.success) return r.data;
  const fields = r.error.issues.map((i) => ({ path: [where, ...i.path.map(String)].join("."), problem: i.message }));
  throw new ApiFailure("invalid", `the ${where} does not fit this request`, { fields });
}

export const bodyOf = <T extends z.ZodType>(request: FastifyRequest, schema: T): z.infer<T> => parse(schema, request.body, "body");
export const queryOf = <T extends z.ZodType>(request: FastifyRequest, schema: T): z.infer<T> => parse(schema, request.query, "query");

/** One path parameter, already proven in scope by the core's resolver; an absent one answers invalid. */
export function paramOf(request: FastifyRequest, name: string): string {
  const params = request.params;
  const value = typeof params === "object" && params !== null ? (params as Record<string, unknown>)[name] : undefined;
  if (typeof value !== "string" || value.length === 0) throw new ApiFailure("invalid", `the path has no ${name}`);
  return value;
}

/** An id of a version 2 store: its prefix then 6 to 40 lowercase letters or digits. */
export const idOf = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[0-9a-z]{6,40}$`), `not a ${prefix}_ id`);

export const MoneyIn = z.object({ cents: z.number().int().min(0), currency: z.literal("EUR") }).strict();
export const FileIn = z
  .object({
    fileName: z.string().min(1).max(200),
    contentType: z.enum(["image/jpeg", "image/png", "application/pdf", "image/webp", "image/heic", "application/xml", "text/xml"]),
    contentBase64: z.string().min(1),
  })
  .strict();
export type FileIn = z.infer<typeof FileIn>;

/** A query flag written `true`/`false` (a query string carries text). */
export const QueryBool = z.enum(["true", "false"]).transform((v) => v === "true");
