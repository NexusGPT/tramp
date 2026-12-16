import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { tokenCallOf } from "../../../core/token-auth.js";
import { noticeSenderOf } from "../adapters/notice-sink.js";
import { secretBoxOf } from "../domain/secret-box.js";
import { CreateWebhookBody } from "../domain/webhook.js";
import { MockEventBody, mockWebhookEvent } from "../usecases/mock-webhook-event.js";
import { ctxOf, dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { RouteRegistrar } from "../../../ports/index.js";
import { deleteWebhook, getWebhook, listWebhooks } from "../adapters/webhook-store.js";
import { pageOf, parseOr400 } from "../domain/basics.js";
import { createWebhook, webhookView } from "../usecases/create-webhook.js";
import { listDeliveries } from "../usecases/list-deliveries.js";
import { verifyWebhook } from "../usecases/verify-webhook.js";
import { whenTables, withStatus } from "./gate.js";

const STORES = ["webhook", "webhook_delivery"] as const;
const idOf = (params: unknown): string => (params as { webhookId: string }).webhookId;
/** The app of a developer-token call (a token's subscriptions are its own app's), else null for a session call. */
const appOfCaller = (req: FastifyRequest): string | null => {
  const id = tokenCallOf(req)?.actor?.id ?? null;
  return id !== null && id.startsWith("dap_") ? id : null;
};
/** The sealed-secret deps; without TRAMP_SECRET_KEY the route answers 501 naming the setting. */
function depsOf(r: RouteRegistrar, req: FastifyRequest) {
  const key = r.env.TRAMP_SECRET_KEY;
  if (key === undefined) throw new ApiFailure("not_built", "needs the TRAMP_SECRET_KEY setting (at least 32 characters) to seal and open webhook signing secrets");
  return { db: dbOf(ctxOf(req)).pool, box: secretBoxOf(key), sender: noticeSenderOf(r.env), clock: ctxOf(req).ports.clock };
}

/** Section 6.3: notices (DEV-18, DEV-19, DEV-24). Every route waits for the webhook tables (contract-fix-v2). */
export function serveWebhooks(r: RouteRegistrar): void {
  r.serve("GET /v1/webhooks", whenTables(STORES, async (req) => {
    const ctx = ctxOf(req);
    const rows = await listWebhooks(dbOf(ctx).pool, sessionOf(ctx).organisationId, pageOf(req.query));
    return { items: rows.map(webhookView) };
  }));
  r.serve("POST /v1/webhooks", withStatus(201, whenTables(STORES, async (req) => {
    const ctx = ctxOf(req);
    const body = parseOr400(CreateWebhookBody.extend({ appId: z.string().regex(/^dap_[0-9a-z]{6,40}$/).optional() }), req.body);
    const tokenApp = appOfCaller(req);
    if (tokenApp !== null && body.appId !== undefined && body.appId !== tokenApp) {
      throw new ApiFailure("invalid", "a developer token's subscriptions belong to its own app", { fields: [{ path: "/appId", problem: "not the token's app" }] });
    }
    const appId = tokenApp ?? body.appId;
    if (appId === undefined) throw new ApiFailure("invalid", "a session call names the app", { fields: [{ path: "/appId", problem: "required without a developer token" }] });
    const { appId: _named, ...rest } = body;
    return createWebhook(depsOf(r, req), { organisationId: sessionOf(ctx).organisationId, appId, body: rest });
  })));
  r.serve("GET /v1/webhooks/{webhookId}", whenTables(STORES, async (req) => {
    const ctx = ctxOf(req);
    const hook = await getWebhook(dbOf(ctx).pool, sessionOf(ctx).organisationId, idOf(req.params));
    if (hook === null) throw new ApiFailure("not_found", "not found");
    return webhookView(hook);
  }));
  r.serve("DELETE /v1/webhooks/{webhookId}", whenTables(STORES, async (req) => {
    const ctx = ctxOf(req);
    if (!(await deleteWebhook(dbOf(ctx).pool, sessionOf(ctx).organisationId, idOf(req.params)))) throw new ApiFailure("not_found", "not found");
    return {};
  }));
  r.serve("POST /v1/webhooks/{webhookId}/verify", whenTables(STORES, async (req) => {
    const ctx = ctxOf(req);
    const { challenge } = parseOr400(z.object({ challenge: z.string().min(1).max(200) }).strict(), req.body);
    return verifyWebhook({ db: dbOf(ctx).pool, clock: ctx.ports.clock }, { organisationId: sessionOf(ctx).organisationId, webhookId: idOf(req.params), challenge });
  }));
  r.serve("POST /v1/webhooks/mock-event", whenTables(STORES, async (req) =>
    mockWebhookEvent(depsOf(r, req), { organisationId: sessionOf(ctxOf(req)).organisationId, tokenAppId: appOfCaller(req), body: parseOr400(MockEventBody, req.body) }),
  ));
  r.serve("GET /v1/webhooks/{webhookId}/deliveries", whenTables(STORES, async (req) => listDeliveries(ctxOf(req), idOf(req.params), req.query)));
}

