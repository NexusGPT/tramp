import { randomInt } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { ApiFailure } from "../../ports/index.js";

/**
 * The boundary of every request of this part: the route table gives no zod body for version 2 requests, so each use
 * case parses its own input here with the contract's primitives, and a refusal names each field (400 invalid).
 */
export function parseInput<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const parsed = schema.safeParse(value ?? {});
  if (parsed.success) return parsed.data;
  const fields = parsed.error.issues.map((i) => ({ path: i.path.map(String).join(".") || "/", problem: i.message }));
  throw new ApiFailure("invalid", `the request is not valid: ${fields.map((f) => `${f.path}: ${f.problem}`).join("; ")}`, { fields });
}

/** One refusal naming one field. */
export function invalidField(path: string, problem: string): ApiFailure {
  return new ApiFailure("invalid", `${path}: ${problem}`, { fields: [{ path, problem }] });
}

const Params = z.record(z.string(), z.string());

/** A path parameter (already checked for scope by the core when its name ends in Id). */
export function paramOf(request: FastifyRequest, name: string): string {
  const params = Params.safeParse(request.params);
  const value = params.success ? params.data[name] : undefined;
  if (value === undefined || value === "") throw invalidField(name, "missing");
  return value;
}

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

/** A new id of a version 2 store: its prefix and 20 random characters (the shape of core/ids.ts). */
export function idWith(prefix: string): string {
  let body = "";
  for (let i = 0; i < 20; i += 1) body += ALPHABET[randomInt(ALPHABET.length)];
  return `${prefix}_${body}`;
}

/** An IBAN as compared: no spaces, upper case. */
export function plainIban(iban: string): string {
  return iban.replace(/\s+/g, "").toUpperCase();
}
