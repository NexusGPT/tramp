import type { RouteRegistrar } from "../../../src/ports/index.js";

/** A stand-in route file of the reports part, for the tests of tests/core-seams only (never in src/routes). */
export default function routes(r: RouteRegistrar): void {
  r.serve("POST /v1/reports/run", async () => ({ id: "rpt_0123456789", rows: [] }));
  r.serve("POST /v1/reports/export", async () => ({ rows: [] }));
  r.serve("DELETE /v1/shares/{shareId}", async () => ({ removed: true }));
  r.serve("POST /v1/dashboards", async () => ({ id: "dsh_0123456789", hasDb: r.db !== undefined && r.db !== null }));
}
