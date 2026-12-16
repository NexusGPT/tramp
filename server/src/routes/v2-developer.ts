import { serveApps } from "../areas/developer/http/apps.js";
import { serveCustom } from "../areas/developer/http/custom.js";
import { serveDirectory } from "../areas/developer/http/directory.js";
import { serveOauth } from "../areas/developer/http/oauth.js";
import { servePending } from "../areas/developer/http/pending.js";
import { serveTrust } from "../areas/developer/http/trust.js";
import { serveWebhooks } from "../areas/developer/http/webhooks.js";
import { bindNoticePort } from "../areas/developer/notice-port.js";
import { ensureScopeResolvers } from "../areas/developer/scope-resolvers.js";
import type { RouteRegistrar } from "../ports/index.js";

/**
 * Route file of lane svc-developer: every route of contracts/src/v2/route-table.ts whose file is "v2-developer"
 * (docs/spec/developer-platform.md section 6), 44 routes. Every key is named here word for word
 * (server/tests/contract-route-files.spec.ts reads this file's text). Thin: each group lives in
 * server/src/areas/developer/http/. The core has already checked the session (or skipped it for an open route), the
 * path ids' scope and the right.
 */
const KEYS = [
  "POST /v1/ai-usage/unified",
  "GET /v1/apps",
  "POST /v1/apps/suggestions",
  "GET /v1/custom-records/tables",
  "POST /v1/custom-records/tables",
  "PATCH /v1/custom-records/tables/{tableName}",
  "POST /v1/custom-records/tables/{tableName}/columns",
  "PATCH /v1/custom-records/tables/{tableName}/columns/{columnName}",
  "DELETE /v1/custom-records/tables/{tableName}/rows",
  "GET /v1/custom-records/tables/{tableName}/rows",
  "PUT /v1/custom-records/tables/{tableName}/rows",
  "POST /v1/custom-records/tables/{tableName}/rows/append",
  "POST /v1/custom-records/tables/{tableName}/rows/remove",
  "PATCH /v1/custom-records/tables/{tableName}/rows/{rowId}",
  "GET /v1/developer/ai-access",
  "PUT /v1/developer/ai-access",
  "GET /v1/developer/apps",
  "POST /v1/developer/apps",
  "GET /v1/developer/apps/{appId}",
  "PATCH /v1/developer/apps/{appId}",
  "POST /v1/developer/apps/{appId}/decision",
  "PUT /v1/developer/apps/{appId}/listing",
  "POST /v1/developer/apps/{appId}/production",
  "POST /v1/developer/apps/{appId}/secret",
  "POST /v1/developer/apps/{appId}/state",
  "POST /v1/developer/domains",
  "POST /v1/developer/domains/{domainId}/check",
  "GET /v1/developer/issuers",
  "POST /v1/developer/issuers",
  "DELETE /v1/developer/issuers/{issuerId}",
  "POST /v1/developer/redirects",
  "GET /v1/oauth/authorize",
  "POST /v1/oauth/authorize",
  "POST /v1/oauth/revoke",
  "POST /v1/oauth/token",
  "POST /v1/sandbox/actions",
  "GET /v1/tasks/{taskId}",
  "GET /v1/webhooks",
  "POST /v1/webhooks",
  "POST /v1/webhooks/mock-event",
  "DELETE /v1/webhooks/{webhookId}",
  "GET /v1/webhooks/{webhookId}",
  "GET /v1/webhooks/{webhookId}/deliveries",
  "POST /v1/webhooks/{webhookId}/verify",
] as const;

export default function routes(r: RouteRegistrar): void {
  ensureScopeResolvers();
  bindNoticePort(r);
  const named = new Set<string>(KEYS);
  const served = new Set<string>();
  const counted: RouteRegistrar = {
    env: r.env,
    ports: r.ports,
    db: r.db ?? null,
    serve: (key, handler) => {
      if (!named.has(key)) throw new Error(`server/src/routes/v2-developer.ts: ${key} is not one of its named keys`);
      served.add(key);
      r.serve(key, handler);
    },
  };
  serveApps(counted);
  serveOauth(counted);
  serveWebhooks(counted);
  serveTrust(counted);
  serveCustom(counted);
  serveDirectory(counted);
  servePending(counted);
  const missing = KEYS.filter((k) => !served.has(k));
  if (missing.length > 0) throw new Error(`server/src/routes/v2-developer.ts: no handler for ${missing.join(", ")}`);
}
