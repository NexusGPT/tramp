/**
 * The typed request list of the service, generated from contracts/openapi.json by `npm --workspace web run api`
 * (openapi-typescript into ./schema.d.ts; never edit that file by hand). Screens call the service through
 * `$api` (./query.ts, TanStack Query) or `api` (./client.ts, for a one-off call).
 */
import type { components, operations, paths } from "./schema";

export type { components, operations, paths };
export type Schemas = components["schemas"];

/** GET /v1/me: who is looking, with role, scope, rights and the companies in scope. */
export type MeAnswer = Schemas["Me"];
export type RoleName = MeAnswer["access"]["role"];
export type RightName = keyof MeAnswer["rights"] & string;
