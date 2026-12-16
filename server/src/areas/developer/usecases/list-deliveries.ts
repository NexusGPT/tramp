import { dbOf, sessionOf } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { listDeliveries as listStored } from "../adapters/delivery-store.js";
import type { DeliveryView } from "../adapters/delivery-store.js";
import { getWebhook } from "../adapters/webhook-store.js";
import { addSeconds, pageOf } from "../domain/basics.js";
import { DEV_DELIVERY_LOG_DAYS } from "../domain/constants.js";

/** GET /v1/webhooks/{webhookId}/deliveries (listDeliveries, DEV-25): each attempt of the last 30 days, newest first, with its notice type and ids. */
export async function listDeliveries(ctx: UseCaseContext, webhookId: string, query: unknown): Promise<{ items: DeliveryView[] }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx).pool;
  if ((await getWebhook(db, session.organisationId, webhookId)) === null) throw new ApiFailure("not_found", "not found");
  const since = addSeconds(ctx.ports.clock.now(), -DEV_DELIVERY_LOG_DAYS * 86_400);
  return { items: await listStored(db, session.organisationId, webhookId, { since, pageSize: pageOf(query).pageSize }) };
}
