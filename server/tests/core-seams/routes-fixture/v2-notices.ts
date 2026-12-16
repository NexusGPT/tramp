import { rawBodyOf } from "../../../src/core/parsers.js";
import type { RouteRegistrar } from "../../../src/ports/index.js";

/** A stand-in route file of the notices part, for tests/core-seams/core-calls.spec.ts only (never in src/routes). */
export default function routes(r: RouteRegistrar): void {
  r.serve("POST /v1/inbound/slack", async (request) => ({ raw: rawBodyOf(request) ?? null, body: request.body }));
}
