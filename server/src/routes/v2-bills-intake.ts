import { registerBillsIntakeArea } from "../areas/bills-intake/register.js";
import { serveBills } from "../areas/bills-intake/routes-bills.js";
import { serveIntake } from "../areas/bills-intake/routes-intake.js";
import type { RouteRegistrar } from "../ports/index.js";

registerBillsIntakeArea();

/**
 * The 41 requests of bill-pay.md section 6 that the route table gives v2-bills-intake (V2.v2RoutesOfFile). Thin: the
 * core already checked the session, the scope of every id and the route's action; each input is parsed by the area's
 * own schema in areas/bills-intake/serve.ts, then one use case runs.
 *
 * Every key is named here word for word (server/tests/contract-route-files.spec.ts reads this file's text); a key served but not named, or named but not served, stops the start.
 */
const KEYS = [
  "DELETE /v1/bill-intake/rules",
  "DELETE /v1/bill-series/{seriesId}",
  "DELETE /v1/bills/{billId}/hold",
  "DELETE /v1/bills/{billId}/links/{otherBillId}",
  "GET /share/{token}",
  "GET /v1/bill-intake",
  "GET /v1/bill-intake/log",
  "GET /v1/bill-rules",
  "GET /v1/bill-series",
  "GET /v1/bills/{billId}/activity",
  "GET /v1/bills/{billId}/comments",
  "GET /v1/entities/{entityId}/payables/ageing",
  "GET /v1/fee-forms/{entityId}/{year}",
  "GET /v1/group/payables",
  "PATCH /v1/bill-series/{seriesId}",
  "POST /v1/bill-intake/forwarding/confirm",
  "POST /v1/bill-intake/rules",
  "POST /v1/bill-series",
  "POST /v1/bills/approve",
  "POST /v1/bills/imports",
  "POST /v1/bills/sync-imports",
  "POST /v1/bills/{billId}/alerts/{alertId}/dismiss",
  "POST /v1/bills/{billId}/archive",
  "POST /v1/bills/{billId}/comments",
  "POST /v1/bills/{billId}/copy",
  "POST /v1/bills/{billId}/documents",
  "POST /v1/bills/{billId}/documents/{documentId}/move",
  "POST /v1/bills/{billId}/hold",
  "POST /v1/bills/{billId}/remind",
  "POST /v1/bills/{billId}/resubmit",
  "POST /v1/fee-forms/{entityId}/{year}/correct",
  "POST /v1/fee-forms/{entityId}/{year}/lines/{lineId}/send",
  "POST /v1/fee-forms/{entityId}/{year}/write",
  "POST /v1/suppliers/{supplierId}/portal-invite",
  "POST /v1/tables/{tableKey}/export",
  "POST /v1/uploads",
  "POST /v1/uploads/{uploadId}/done",
  "PUT /v1/bill-intake",
  "PUT /v1/bill-intake/logins/{supplierId}",
  "PUT /v1/bill-rules",
  "PUT /v1/bills/{billId}/links/{otherBillId}",
] as const;

export default function routes(r: RouteRegistrar): void {
  const named = new Set<string>(KEYS);
  const served = new Set<string>();
  const counted: RouteRegistrar = {
    env: r.env,
    ports: r.ports,
    db: r.db ?? null,
    serve: (key, handler) => {
      if (!named.has(key)) throw new Error(`server/src/routes/v2-bills-intake.ts: ${key} is not one of its named keys`);
      served.add(key);
      r.serve(key, handler);
    },
  };
  serveBills(counted);
  serveIntake(counted);
  const missing = KEYS.filter((k) => !served.has(k));
  if (missing.length > 0) throw new Error(`server/src/routes/v2-bills-intake.ts: no handler for ${missing.join(", ")}`);
}
