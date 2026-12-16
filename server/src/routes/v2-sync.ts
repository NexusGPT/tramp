import { serveInterface, serveSession } from "../areas/sync/http/serve.js";
import { ensureRegistered } from "../areas/sync/register.js";
import type { RouteRegistrar } from "../ports/index.js";

/**
 * Route file of lane svc-sync: every route of contracts/src/v2/route-table.ts whose file is "v2-sync"
 * (docs/spec/accounting-sync.md section 6), 35 routes. Thin: the use cases live in server/src/areas/sync/.
 * The core has already checked the session (or skipped it for a dev_token route), the path ids' scope and the right.
 */
export default function routes(r: RouteRegistrar): void {
  ensureRegistered(r.env);
  serveSession(r);
  serveInterface(r);
}
