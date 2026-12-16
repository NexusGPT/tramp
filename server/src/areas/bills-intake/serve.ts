import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { ctxOf } from "../../core/index.js";
import type { UseCaseContext } from "../../ports/index.js";
import { parseInput } from "./input.js";

/** The thin helpers of this part's route file: parse each input with its schema, run the use case, set 201. */
export const body = <S extends z.ZodType>(s: S, q: FastifyRequest): z.infer<S> => parseInput(s, q.body, "body");
export const query = <S extends z.ZodType>(s: S, q: FastifyRequest): z.infer<S> => parseInput(s, q.query, "query");
/** One path parameter (its id rule was already checked by the core's scope step). */
export const param = (q: FastifyRequest, name: string): string => parseInput(z.object({ [name]: z.string().min(1).max(200) }).passthrough(), q.params, "params")[name] as string;
export const ctx = (q: FastifyRequest): UseCaseContext => ctxOf(q);
export const created = <T>(reply: FastifyReply, value: T): T => {
  reply.code(201);
  return value;
};
