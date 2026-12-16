import type pg from "pg";
import type { Clock } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { appInOrganisation } from "../adapters/dev-app-store.js";
import type { NoticeSender } from "../adapters/notice-sender.js";
import { insertWebhook } from "../adapters/webhook-store.js";
import type { WebhookRow } from "../adapters/webhook-store.js";
import { newV2Id } from "../domain/basics.js";
import type { SecretBox } from "../domain/secret-box.js";
import { sha256 } from "../domain/secrets.js";
import { newChallenge, newSigningSecret, signatureOf, webhookProblems } from "../domain/webhook.js";
import type { CreateWebhookBody } from "../domain/webhook.js";

export interface WebhookDeps {
  db: Pick<pg.Pool, "query">;
  box: SecretBox;
  sender: NoticeSender;
  clock: Clock;
}

/** What a subscription shows: never its secret, never its challenge. */
export type WebhookView = Omit<WebhookRow, "secretEncrypted" | "challengeSha256">;
export function webhookView(w: WebhookRow): WebhookView {
  const { secretEncrypted: _s, challengeSha256: _c, ...shown } = w;
  return shown;
}

/**
 * POST /v1/webhooks (createWebhook, DEV-18): stores the address, the event types and up to five extra headers, state
 * `pending_verification`; answers the signing secret ONCE. Then tramp posts a `webhook.verification` notice with a
 * random challenge to the address (DEV-19); only the exact challenge activates it (verify-webhook.ts).
 */
export async function createWebhook(deps: WebhookDeps, input: { organisationId: string; appId: string; body: CreateWebhookBody }): Promise<WebhookView & { secret: string }> {
  const problems = webhookProblems(input.body);
  if (problems.length > 0) throw new ApiFailure("invalid", "the subscription does not hold", { fields: problems });
  if (!(await appInOrganisation(deps.db, input.organisationId, input.appId))) throw new ApiFailure("not_found", "not found");
  const now = deps.clock.now();
  const secret = newSigningSecret();
  const challenge = newChallenge();
  const row = await insertWebhook(deps.db, {
    id: newV2Id("whk"), organisationId: input.organisationId, appId: input.appId, endpointUrl: input.body.endpointUrl,
    eventTypes: [...new Set(input.body.eventTypes)], extraHeaders: input.body.extraHeaders, secretEncrypted: deps.box.seal(secret),
    state: "pending_verification", challengeSha256: sha256(challenge), createdAt: now, updatedAt: now,
  });
  const rawBody = JSON.stringify({ id: newV2Id("whe"), type: "webhook.verification", createdAt: now, organisationId: row.organisationId, object: { webhookId: row.id, challenge } });
  await deps.sender.post({
    url: row.endpointUrl,
    headers: { "content-type": "application/json", ...row.extraHeaders, "x-tramp-signature": signatureOf(secret, rawBody) },
    rawBody,
  });
  return { ...webhookView(row), secret };
}
