import type { Access } from "@tramp/contracts";
import type { Ports } from "./connectors.js";
import type { ServerEnv } from "./env.js";

/**
 * What server-core hands every use case. `session` is null only on the open routes.
 * `entityIds` is the result of entitiesInScope(person, organisation's entities), computed once per call:
 * every query filters on it; a record outside it answers not_found (docs/CONTRACT.md "## Organisation model").
 */
export interface Session {
  personId: string;
  organisationId: string;
  access: Access;
  loneMode: boolean;
  entityIds: string[];
}

export interface UseCaseContext {
  session: Session | null;
  ports: Ports;
  env: ServerEnv;
}

/** The inputs of one route, already validated against the contract by the registrar. */
export interface RouteInput<P = undefined, Q = undefined, B = undefined> {
  params: P;
  query: Q;
  body: B;
}
