import type { RouteRegistrar } from "../../../src/ports/index.js";

/** A stand-in route file of the accounting-sync part (a dev_token route), for the tests of tests/core-seams only. */
export default function routes(r: RouteRegistrar): void {
  r.serve("POST /v1/accounting/sync-results", async () => ({ accepted: true }));
}
