import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Ports } from "../ports/index.js";
import { readOnlyOperation } from "../ports/v2/index.js";
import { callOf, routeConfigOf } from "./context.js";
import type { CoreDatabase } from "./database.js";
import { requireDatabase } from "./database.js";
import type { EventExtras } from "./event-extended.js";
import { appendEvent, eventOf, WRITE_RECORDS } from "./event-log.js";
import { tokenCallOf } from "./token-auth.js";
import { v2SpecOf } from "./v2-stubs.js";

const READS = new Set(["GET", "HEAD", "OPTIONS"]);
export const isWrite = (method: string): boolean => !READS.has(method);
const ok = (status: number): boolean => status >= 200 && status < 300;

const ID_SHAPE = /^[a-z][a-z0-9]{0,7}_[0-9a-z]{6,40}$/;
function idAt(value: unknown, key: string): string | null {
  if (typeof value !== "object" || value === null) return null;
  const v = (value as Record<string, unknown>)[key];
  return typeof v === "string" && ID_SHAPE.test(v) ? v : null;
}
function firstParamId(params: unknown): string | null {
  if (typeof params !== "object" || params === null) return null;
  for (const v of Object.values(params as Record<string, unknown>)) if (typeof v === "string" && ID_SHAPE.test(v)) return v;
  return null;
}

/** The 0004 columns the core knows for a call: who acted (a person, or a token and the person it acts for), the record, the address. */
function extrasOf(request: FastifyRequest, personId: string | null, recordId: string): EventExtras {
  const actor = tokenCallOf(request)?.actor;
  const who: EventExtras = actor === undefined
    ? { actorType: personId === null ? "tramp" : "person", actorId: personId }
    : { actorType: actor.type, actorId: actor.id, tokenId: actor.tokenId, actsForId: actor.actsForId ?? personId };
  return { ...who, subjectId: recordId, ip: request.ip };
}

/**
 * Check 4 of every call: a successful write appends ONE event-log row (person, operationId, record).
 * Every version 2 write files its row except the core's compute-only list (ports/v2 COMPUTE_ONLY_OPERATIONS).
 */
export function addEventStep(app: FastifyInstance, deps: { ports: Ports; db: CoreDatabase | null }): void {
  const { ports, db } = deps;
  app.addHook("preSerialization", async (request, reply, payload) => {
    const config = routeConfigOf(request);
    const state = callOf(request);
    const v2 = v2SpecOf(request);
    if (v2 !== undefined && config.operationId === null && state && isWrite(request.method) && ok(reply.statusCode)) {
      // A version 2 write: one event-log row (person, operationId, record). A write with no session files its own row.
      state.eventSettled = true;
      const session = state.ctx.session;
      if (session === null || readOnlyOperation(v2)) return payload;
      // a write that names no record (an export, a bulk run) files its row on the organisation
      const recordId = firstParamId(request.params) ?? idAt(payload, "id") ?? idAt(request.body, "id") ?? session.organisationId;
      await appendEvent(requireDatabase(db), { organisationId: session.organisationId, personId: session.personId, action: v2.operationId, recordId, at: ports.clock.now(), extras: extrasOf(request, session.personId, recordId) });
      return payload;
    }
    if (!isWrite(request.method) || !ok(reply.statusCode) || config.operationId === null || !state) return payload;
    const event = eventOf({ operationId: config.operationId, session: state.ctx.session, params: request.params, body: request.body, response: payload });
    if ("skip" in event) {
      state.eventSettled = true;
      if (WRITE_RECORDS[config.operationId]?.from !== "none") request.log.error({ operationId: config.operationId, why: event.skip }, "write without an event-log row");
      return payload;
    }
    await appendEvent(requireDatabase(db), { ...event, action: config.operationId, at: ports.clock.now(), extras: extrasOf(request, event.personId, event.recordId) });
    state.eventSettled = true;
    return payload;
  });

  app.addHook("onResponse", async (request, reply) => {
    const config = routeConfigOf(request);
    const state = callOf(request);
    if (!isWrite(request.method) || !ok(reply.statusCode) || config.operationId === null || !state || state.eventSettled) return;
    if (WRITE_RECORDS[config.operationId]?.from === "none") return;
    request.log.error({ operationId: config.operationId }, "a write answered 2xx without passing the event-log step (its answer was not an object)");
  });
}
