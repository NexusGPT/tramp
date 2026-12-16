import type { RouteRegistrar } from "../../../src/ports/index.js";

/** A stand-in route file of the invoices part, for the tests of tests/core-seams only (never in src/routes). */
export default function routes(r: RouteRegistrar): void {
  r.serve("POST /v1/credit-notes", async () => ({ id: "cn_0123456789" }));
}
