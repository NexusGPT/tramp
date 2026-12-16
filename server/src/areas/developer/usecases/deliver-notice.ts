import { ensureEvent, insertDelivery } from "../adapters/delivery-store.js";
import type { DeliveryRow } from "../adapters/delivery-store.js";
import type { WebhookRow } from "../adapters/webhook-store.js";
import { newV2Id } from "../domain/basics.js";
import { signatureOf } from "../domain/webhook.js";
import type { WebhookDeps } from "./create-webhook.js";

/** One notice as every attempt carries it (DEV-20, DEV-22): the same id across attempts, `createdAt` in every one. */
export interface Notice {
  id: string;
  type: string;
  createdAt: string;
  organisationId: string;
  object: Record<string, unknown>;
}

const RETRYABLE = (status: number | null): boolean => status === null || status === 429 || status >= 500;
const ATTEMPTS_MAX = 10;

/**
 * Posts ONE attempt of one notice to one active subscription and writes its delivery row (DEV-20, DEV-21):
 * - the raw body is the notice as JSON; `X-Tramp-Signature` is the HMAC-SHA256 of exactly that raw body with the
 *   subscription's secret (opened from its sealed bytes), `X-Tramp-Webhook-Id` the notice id;
 * - 2xx is `ok`; 429, 5xx and no answer are `retrying` (or `gave_up` at attempt 10); a 3xx or another 4xx is
 *   `failed` and never retried (a receiver answering 404 gets exactly one attempt).
 * The retry schedule (backoff with jitter, Retry-After) is the delivery job's, which needs the webhook tables.
 */
export async function deliverNotice(deps: WebhookDeps, input: { webhook: WebhookRow; notice: Notice; attempt: number }): Promise<DeliveryRow> {
  const { webhook, notice, attempt } = input;
  const rawBody = JSON.stringify(notice);
  const headers = {
    "content-type": "application/json",
    ...webhook.extraHeaders,
    "x-tramp-webhook-id": notice.id,
    "x-tramp-signature": signatureOf(deps.box.open(webhook.secretEncrypted), rawBody),
  };
  await ensureEvent(deps.db, notice);
  const sentAt = deps.clock.now();
  const answer = await deps.sender.post({ url: webhook.endpointUrl, headers, rawBody });
  const ok = answer.status !== null && answer.status >= 200 && answer.status < 300;
  const retry = !ok && RETRYABLE(answer.status);
  const row: DeliveryRow = {
    id: newV2Id("whd"),
    organisationId: webhook.organisationId,
    webhookId: webhook.id,
    eventId: notice.id,
    attempt,
    sentAt,
    statusCode: answer.status,
    durationMs: answer.durationMs,
    outcome: ok ? "ok" : retry ? (attempt >= ATTEMPTS_MAX ? "gave_up" : "retrying") : "failed",
    nextAt: null,
  };
  await insertDelivery(deps.db, row);
  return row;
}
