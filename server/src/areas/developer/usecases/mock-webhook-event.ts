import { z } from "zod";
import { appInOrganisation } from "../adapters/dev-app-store.js";
import { activeSubscriptionsFor } from "../adapters/webhook-store.js";
import { newV2Id } from "../domain/basics.js";
import { NOTICE_EVENTS, noticeObjectProblems } from "../domain/webhook.js";
import type { WebhookDeps } from "./create-webhook.js";
import { deliverNotice } from "./deliver-notice.js";
import { ApiFailure } from "../../../ports/http.js";

export const MockEventBody = z
  .object({ eventType: z.string(), objectId: z.string().max(60).optional(), objectMetadata: z.record(z.string(), z.unknown()).optional(), appId: z.string().regex(/^dap_[0-9a-z]{6,40}$/).optional() })
  .strict();

/**
 * POST /v1/webhooks/mock-event (mockWebhookEvent, DEV-23): sends one test notice of the chosen type to every ACTIVE
 * subscription of ONE app of the organisation that lists the type: a token's own app, or the app a session call names
 * (a token naming another app is refused). The caller's objectId and objectMetadata follow the notices' ids-and-kinds
 * rule (never a name or an amount). Answers how many it reached; each attempt is written to the delivery log.
 */
export async function mockWebhookEvent(deps: WebhookDeps, input: { organisationId: string; tokenAppId: string | null; body: z.infer<typeof MockEventBody> }): Promise<{ reached: number }> {
  const { body } = input;
  if (!NOTICE_EVENTS.includes(body.eventType)) throw new ApiFailure("invalid", "unknown event type", { fields: [{ path: "/eventType", problem: "not one of developer-platform.md 7.2" }] });
  if (input.tokenAppId !== null && body.appId !== undefined && body.appId !== input.tokenAppId) {
    throw new ApiFailure("invalid", "a developer token's mock notices go to its own app", { fields: [{ path: "/appId", problem: "not the token's app" }] });
  }
  const appId = input.tokenAppId ?? body.appId;
  if (appId === undefined) throw new ApiFailure("invalid", "a session call names the app", { fields: [{ path: "/appId", problem: "required without a developer token" }] });
  if (!(await appInOrganisation(deps.db, input.organisationId, appId))) throw new ApiFailure("not_found", "not found");
  const named = { ...(body.objectId !== undefined ? { id: body.objectId } : {}), ...(body.objectMetadata ?? {}) };
  const problems = Object.keys(named).length === 0 ? [] : noticeObjectProblems(named);
  if (problems.length > 0) throw new ApiFailure("invalid", "a mock notice carries ids and kinds only", { fields: problems });
  const targets = await activeSubscriptionsFor(deps.db, input.organisationId, body.eventType, appId);
  const notice = { id: newV2Id("whe"), type: body.eventType, createdAt: deps.clock.now(), organisationId: input.organisationId, object: { id: body.objectId ?? null, ...(body.objectMetadata ?? {}), mock: true } };
  for (const webhook of targets) await deliverNotice(deps, { webhook, notice, attempt: 1 });
  return { reached: targets.length };
}
